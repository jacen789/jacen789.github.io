import { applyBatchReplace, computeLineDiff, formatUnifiedDiff } from './engine.js?v=27';

// One worker per outstanding operation, terminated on replacement or timeout.
// No user content leaves this origin or enters persistent storage.
self.onmessage = ({ data: { type, args } }) => {
  if (type === 'replace') {
    self.postMessage(applyBatchReplace(...args));
  } else if (type === 'compare') {
    self.postMessage({ result: computeLineDiff(...args), patch: formatUnifiedDiff(...args) });
  }
};
