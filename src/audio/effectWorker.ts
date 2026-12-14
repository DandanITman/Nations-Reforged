// Hand each ready variant straight to the mixer without copying its sample data.
import { renderEffects } from './renderEffects';

self.onmessage = (event: MessageEvent<number>): void => {
  for (const samples of renderEffects(event.data)) {
    self.postMessage(samples, { transfer: [samples.data.buffer] });
  }
};
