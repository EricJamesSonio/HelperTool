'use strict';

// This extracts the core decision-making from the UI so the background server
// can use it without needing a DOM.

export function processText(text) {
  if (!text || typeof text !== 'string') return { kind: 'unknown', text: '' };
  
  const trimmed = text.trim();
  
  // Check for the required markers based on AI_RULE_LATEST.md
  if (trimmed.startsWith('^|send-file-contents|^')) {
    // Extract the paths. They should be on the lines after the marker.
    // We also handle the case where it's wrapped in a ```text block.
    let content = trimmed;
    const blockMatch = /```(?:text)?\n([\s\S]*?)\n```/.exec(content);
    if (blockMatch) {
        content = blockMatch[1];
    }
    
    const lines = content.split('\n');
    const paths = [];
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line && !line.startsWith('```')) {
            paths.push(line);
        }
    }
    return { kind: 'file_request', paths };
  }

  if (trimmed === '^|provide-codebase|^' || trimmed.startsWith('^|provide-codebase|^')) {
    return { kind: 'codebase_request' };
  }

  if (trimmed.startsWith('^|output-results|^')) {
    // This is code that needs to be applied. 
    // We strip the marker so the seeder parser can process the code blocks.
    const codeText = trimmed.replace('^|output-results|^', '').trim();
    return { kind: 'file_changes', text: codeText };
  }

  if (trimmed.startsWith('^|human-review-needed|^')) {
    return { kind: 'human_review', text: trimmed.replace('^|human-review-needed|^', '').trim() };
  }
  
  if (trimmed.startsWith('^|done-ready-review|^')) {
    return { kind: 'done_ready_review', text: trimmed.replace('^|done-ready-review|^', '').trim() };
  }

  return { kind: 'unknown', text: trimmed };
}