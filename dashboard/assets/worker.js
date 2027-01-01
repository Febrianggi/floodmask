/* Runs the heavy work away from the page, so the map stays smooth. */
import { passes, choose, mapArea, network } from "./engine.js";
const stop = new Map();
onmessage = async ({ data: { id, job, ...m } }) => {
  if (job === "stop") return stop.get(m.which)?.abort();
  const ctl = new AbortController(); stop.set(id, ctl);
  const note = (text, share) => postMessage({ id, note: text, share });
  try {
    if (job === "passes") {
      const list = await passes(m.box, m.points, m.from, m.to), pick = choose(list, m.time);
      postMessage({ id, done: { pick, newest: list[0] && { time: list[0].time, seen: list[0].seen } } });
    } else if (job === "map") {
      note("Loading the model", 0);
      const net = await network(m.model, m, (s) => note("Loading the model", s));
      ctl.signal.throwIfAborted();
      const r = await mapArea({ ...m, net, signal: ctl.signal, note });
      postMessage({ id, done: { ...r, engine: net.ep } }, [r.flood.buffer, r.water.buffer, r.now.buffer, r.before.buffer]);
    }
  } catch (e) { postMessage({ id, error: ctl.signal.aborted ? "stopped" : String(e?.message ?? e) }); }
  stop.delete(id);
};
