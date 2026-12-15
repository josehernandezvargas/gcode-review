import { analyzeCollisions, analyzeSupport, analyzeToolpath } from '../analysis';
import type { AnalysisRequest, AnalysisResponse } from './protocol';

// Same cast-through-unknown trick as parser.worker.ts: pulling in the
// "webworker" lib would clash with the "dom" lib the rest of the app uses.
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage: (message: AnalysisResponse) => void;
};

function run(request: AnalysisRequest): AnalysisResponse {
  switch (request.kind) {
    case 'support':
      return { type: 'done', report: analyzeSupport(request.packed, request.options) };
    case 'collisions':
      return { type: 'done', report: analyzeCollisions(request.packed, request.options) };
    default:
      return { type: 'done', report: analyzeToolpath(request.packed, request.options) };
  }
}

ctx.onmessage = (event) => {
  try {
    ctx.postMessage(run(event.data));
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
