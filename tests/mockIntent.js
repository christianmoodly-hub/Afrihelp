'use strict';

function isAgentStatePrompt(prompt) {
  return String(prompt || '').indexOf('agent_state') !== -1;
}

function isClientIntentPrompt(prompt) {
  return String(prompt || '').indexOf('Classify the client') !== -1;
}

function splitIntentOllama(options) {
  options = options || {};
  var queue = options.queue || null;
  return async function (settings, system, prompt) {
    if (isAgentStatePrompt(prompt)) {
      return { text: JSON.stringify({ agent_state: options.agentState || 'gave_answer' }), timings: {} };
    }
    if (isClientIntentPrompt(prompt)) {
      return { text: JSON.stringify({ intent: options.intent || 'new_question' }), timings: {} };
    }
    if (queue) {
      var next = queue.shift();
      if (!next) throw new Error('unexpected call');
      return next;
    }
    if (typeof options.fallback === 'function') return options.fallback(settings, system, prompt);
    throw new Error('unexpected call');
  };
}

module.exports = {
  isAgentStatePrompt: isAgentStatePrompt,
  isClientIntentPrompt: isClientIntentPrompt,
  splitIntentOllama: splitIntentOllama
};
