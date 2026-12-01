// The Screen tab: scrcpy in the page, through the Mac's adb server.
//
// The page can't open TCP, so every adb server connection is a WebSocket to
// /api/adb, which mmm serve pipes to 127.0.0.1:5037. From there it's plain
// Tango: push the scrcpy server, start it, decode H.264 with WebCodecs.
// Built with `npm run build` into client/mmm/ui/screen.js (committed).

import { AdbServerClient } from "@yume-chan/adb";
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from "@yume-chan/adb-scrcpy";
import {
  AndroidKeyCode, AndroidKeyEventAction, AndroidMotionEventAction, ScrcpyPointerId,
} from "@yume-chan/scrcpy";
import { route } from "./keys.js";
import {
  WebCodecsVideoDecoder, WebGLVideoFrameRenderer, BitmapVideoFrameRenderer,
} from "@yume-chan/scrcpy-decoder-webcodecs";
import { MaybeConsumable, PushReadableStream } from "@yume-chan/stream-extra";

const SERVER_PATH = "/data/local/tmp/mmm-scrcpy-server.jar";

/** One adb server connection = one WebSocket to /api/adb. */
function connector(secret) {
  return {
    connect() {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/api/adb?s=${encodeURIComponent(secret)}`);
        ws.binaryType = "arraybuffer";
        let done;
        const closed = new Promise((r) => { done = r; });
        let push;
        const readable = new PushReadableStream((controller) => {
          push = controller;
        });
        ws.onmessage = (event) => push.enqueue(new Uint8Array(event.data));
        ws.onclose = () => {
          try { push.close(); } catch { /* already closed */ }
          done(undefined);
        };
        ws.onerror = () => reject(new Error("adb server isn't reachable through mmm serve"));
        ws.onopen = () => resolve({
          readable,
          writable: new MaybeConsumable.WritableStream({
            write(chunk) { ws.send(chunk); },
            close() { ws.close(); },
            abort() { ws.close(); },
          }),
          close() { ws.close(); },
          closed,
        });
      });
    },
    addReverseTunnel() { throw new Error("reverse tunnels aren't supported here"); },
    removeReverseTunnel() {},
    clearReverseTunnels() {},
  };
}

/**
 * Start mirroring onto `canvas`. Returns {stop, done}; `done` settles when the
 * stream ends. `status(text)` is called as things happen.
 */
export async function start(canvas, { secret, serial, status }) {
  if (!WebCodecsVideoDecoder.isSupported) {
    throw new Error("This browser can't decode H.264 (use Chrome or Safari)");
  }
  const server = new AdbServerClient(connector(secret));

  status("finding the phone…");
  let devices = await server.getDevices();
  if (serial && !devices.some((d) => d.serial === serial)) {
    status(`adb connect ${serial}…`);
    try {
      await server.wireless.connect(serial);
    } catch (error) {
      throw new Error(`Can't reach ${serial} over adb: ${error.message}`);
    }
    devices = await server.getDevices();
  }
  const device = serial ? devices.find((d) => d.serial === serial) : devices[0];
  if (!device) throw new Error(serial ? `Can't reach ${serial} over adb` : "adb sees no device");
  const adb = await server.createAdb({ serial: device.serial });

  status("pushing scrcpy server…");
  const jar = await fetch("scrcpy-server");
  if (!jar.ok) throw new Error(`scrcpy-server: HTTP ${jar.status}`);
  await AdbScrcpyClient.pushServer(adb, jar.body, SERVER_PATH);

  status("starting…");
  const options = new AdbScrcpyOptions3_3_3({
    audio: false,
    control: true,
    tunnelForward: true,
    videoCodec: "h264",
    stayAwake: true,
  });
  const client = await AdbScrcpyClient.start(adb, SERVER_PATH, options);
  // The server's log must be read or it blocks; keep the tail for errors.
  const output = [];
  client.output.pipeTo(new WritableStream({ write(line) { output.push(line); output.splice(0, output.length - 20); } }))
    .catch(() => {});

  const video = await client.videoStream;
  const renderer = WebGLVideoFrameRenderer.isSupported
    ? new WebGLVideoFrameRenderer(canvas)
    : new BitmapVideoFrameRenderer(canvas);
  const decoder = new WebCodecsVideoDecoder({ codec: video.metadata.codec, renderer });
  const streaming = video.stream.pipeTo(decoder.writable);
  status("live");

  const controller = client.controller;
  const size = () => ({ videoWidth: decoder.width, videoHeight: decoder.height });

  const press = (keyCode, action, metaState = 0, repeat = 0) =>
    controller.injectKeyCode({ action, keyCode, repeat, metaState });
  const onKey = (event) => {
    const r = route(event);
    if (!r) return;
    event.preventDefault();
    const down = event.type === "keydown";
    if (r.text !== undefined) {
      if (down) controller.injectText(r.text);
    } else if (r.tap !== undefined) {
      if (down) { press(r.tap, AndroidKeyEventAction.Down); press(r.tap, AndroidKeyEventAction.Up); }
    } else {
      press(r.key, down ? AndroidKeyEventAction.Down : AndroidKeyEventAction.Up, r.meta, event.repeat ? 1 : 0);
    }
  };
  // Native scrcpy: right click = Back (or wake), middle click = Home.
  const onButton = (event) => {
    if (event.button === 2) {
      controller.backOrScreenOn(AndroidKeyEventAction.Down);
      controller.backOrScreenOn(AndroidKeyEventAction.Up);
    } else if (event.button === 1) {
      press(AndroidKeyCode.AndroidHome, AndroidKeyEventAction.Down);
      press(AndroidKeyCode.AndroidHome, AndroidKeyEventAction.Up);
    }
  };
  const noMenu = (event) => event.preventDefault();
  const touch = (action) => (event) => {
    if (action === AndroidMotionEventAction.Move ? !(event.buttons & 1) : event.button !== 0) return;
    event.preventDefault();
    canvas.focus();
    const box = canvas.getBoundingClientRect();
    const { videoWidth, videoHeight } = size();
    if (!videoWidth || !box.width) return;
    controller.injectTouch({
      action,
      pointerId: ScrcpyPointerId.Finger,
      pointerX: Math.round(((event.clientX - box.left) / box.width) * videoWidth),
      pointerY: Math.round(((event.clientY - box.top) / box.height) * videoHeight),
      videoWidth,
      videoHeight,
      pressure: action === AndroidMotionEventAction.Up ? 0 : 1,
      actionButton: 0,
      buttons: 0,
    });
  };
  const down = touch(AndroidMotionEventAction.Down);
  const move = touch(AndroidMotionEventAction.Move);
  const up = touch(AndroidMotionEventAction.Up);
  canvas.addEventListener("keydown", onKey);
  canvas.addEventListener("keyup", onKey);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("mousedown", onButton);
  canvas.addEventListener("contextmenu", noMenu);

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    canvas.removeEventListener("keydown", onKey);
    canvas.removeEventListener("keyup", onKey);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("mousedown", onButton);
    canvas.removeEventListener("contextmenu", noMenu);
    await client.close().catch(() => {});
    decoder.dispose();
    await adb.close().catch(() => {});
  };
  const done = Promise.race([client.exited, streaming])
    .catch(() => {})
    .then(async () => {
      const wasStopped = stopped;
      await stop();
      if (!wasStopped && output.length) throw new Error(output.at(-1));
    });
  return { stop, done };
}
