import {fit,decode} from './article-model.mjs?v=20261129-1';
let model;
self.onmessage = ({data}) => {
  try {
    if (data.samples) model=fit(data.samples);
    const raw=decode(model,data.frames), contextual=decode(model,data.frames,.25);
    self.postMessage({raw,contextual});
  } catch (error) { self.postMessage({error:error.message}); }
};
