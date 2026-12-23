const micromatch = require('micromatch');

function createIgnoreMatcher(rules) {
    const excludes = [];
    const exceptions = [];

    for (const rule of rules || []) {
        if (typeof rule !== 'string' || !rule) continue;
        const isException = rule.startsWith('!') && !rule.startsWith('!(');
        const pattern = isException ? rule.slice(1) : rule;
        const matcher = micromatch.matcher(pattern, { dot: true });
        (isException ? exceptions : excludes).push(matcher);
    }

    return (relPath) => excludes.some(match => match(relPath))
        && !exceptions.some(match => match(relPath));
}

module.exports = { createIgnoreMatcher };