(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var FALLBACK = "the trouble you're having";

  var VARIANTS = {
    greeting: [
      'Hi, thanks for messaging Afrihost. How can I help you today?',
      'Hello, good to hear from you. How can I help?',
      'Hi there. How can I help you today?'
    ],
    greetingImage: [
      "Hi. I've received your image, but I can't see the picture. How can I help?",
      "Hello. Your image came through, and I can't see what's in it. How can I help you today?"
    ],
    'id-received': [
      "Thank you. I'm confirming the account now.",
      "Thanks for sending that. I'm confirming the account.",
      "Thank you for the ID. I'm just confirming the account."
    ],
    'no-id': [
      'No problem. Please may I have the primary phone number or email address on the account instead?',
      "That's all right. Please send the primary cellphone number or email address linked to the account.",
      'We can use another detail. Please may I have the primary phone number or email on the account?'
    ],
    closing: [
      'Is there anything else I can assist you with today?',
      'Is there anything else I can assist you with?',
      'Is there anything else I can help with today?'
    ],
    signoff: [
      'Thank you for contacting Afrihost. Have a lovely day.',
      'Thank you for chatting with us. Take care.',
      'Thanks for contacting Afrihost, and have a good day.'
    ],
    thirdParty: [
      "I'm sorry about this. Please may I have the account holder's ID number, and the account number or their full name?",
      "Thanks for explaining. Please send the account holder's ID number, and the account number or their full name.",
      "I can help with that. Please may I have the account holder's ID number, plus the account number or the full name on the account?"
    ],
    thirdPartyAsked: [
      "Thank you. I'll carry on with the account holder's details you already sent.",
      "Thanks. I have the account holder's details, and I'm opening the account with those."
    ],
    opening: [
      "Hi, I'm sorry about [problem]. Please may I have your ID number so I can open the account?",
      "Hello, sorry to hear about [problem]. Please send your ID number and I'll take a look.",
      'Hi. I understand [problem] is frustrating. Please may I have your ID number?'
    ],
    openingContinued: [
      "I'm sorry about [problem]. Please may I have your ID number so I can open the account?",
      "Sorry to hear about [problem]. Please send your ID number and I'll take a look.",
      'I understand [problem] is frustrating. Please may I have your ID number?'
    ],
    openingAsked: [
      "I'm sorry about [problem]. I'm still looking at this for you.",
      "Thanks for waiting. I'm sorry about [problem], and I haven't forgotten you."
    ]
  };

  function pick(list, seed) {
    var index = 0;
    var text = String(seed || '');
    for (var i = 0; i < text.length; i++) index = (index + text.charCodeAt(i)) % list.length;
    return list[index];
  }

  function seedOf(analysis) {
    var messages = (analysis && analysis.promptMessages) || [];
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].from === 'client') return messages[i].text || '';
    }
    return analysis && analysis.stage || '';
  }

  function routeFor(analysis) {
    var stage = analysis && analysis.stage;
    if (stage === 'greeting' || stage === 'id-received' || stage === 'no-id' || stage === 'closing' || stage === 'signoff') return 'template';
    if (stage === 'opening' && analysis.thirdParty) return 'template';
    if (stage === 'opening') return 'opening';
    // takeover / verified / solving use the model with sources
    return 'model';
  }

  function cleanProblemPhrase(text) {
    var phrase = String(text || '').split('\n')[0].trim();
    phrase = phrase.replace(/^(phrase|problem)\s*:\s*/i, '').replace(/^["']+|["']+$/g, '').replace(/[.!?]+$/g, '').trim();
    if (!phrase || /\d/.test(phrase)) return FALLBACK;
    var words = phrase.split(/\s+/).filter(Boolean);
    if (!words.length || words.length > 10) return FALLBACK;
    return words.join(' ');
  }

  function composeTemplate(analysis, problem) {
    analysis = analysis || {};
    var stage = analysis.stage;
    var seed = seedOf(analysis);
    var template = '';
    if (stage === 'greeting' && analysis.image) template = pick(VARIANTS.greetingImage, seed);
    else if (stage === 'greeting') template = pick(VARIANTS.greeting, seed);
    else if (stage === 'id-received') template = pick(VARIANTS['id-received'], seed);
    else if (stage === 'no-id') template = pick(VARIANTS['no-id'], seed);
    else if (stage === 'closing') template = pick(VARIANTS.closing, seed);
    else if (stage === 'signoff') template = pick(VARIANTS.signoff, seed);
    else if (stage === 'opening' && analysis.thirdParty) template = pick(analysis.askedHolder ? VARIANTS.thirdPartyAsked : VARIANTS.thirdParty, seed);
    else if (stage === 'opening') template = pick(analysis.askedForId ? VARIANTS.openingAsked : (analysis.agentSpoken ? VARIANTS.openingContinued : VARIANTS.opening), seed);
    else template = pick(VARIANTS.greeting, seed);
    var phrase = cleanProblemPhrase(problem || FALLBACK);
    var text = template.replace(/\[problem\]/g, phrase);
    if (analysis.nudge && text.toLowerCase().indexOf('still here') === -1) text = "I'm still here. " + text;
    if (analysis.cancel && stage !== 'closing' && !/\bcancel/i.test(text)) {
      text += ' May I ask what led you to cancel? I would like to see if we can put it right.';
    }
    return text;
  }

  root.Afrihelp.PROBLEM_FALLBACK = FALLBACK;
  root.Afrihelp.TEMPLATES = VARIANTS;
  root.Afrihelp.routeFor = routeFor;
  root.Afrihelp.cleanProblemPhrase = cleanProblemPhrase;
  root.Afrihelp.composeTemplate = composeTemplate;
})(typeof globalThis !== 'undefined' ? globalThis : this);
