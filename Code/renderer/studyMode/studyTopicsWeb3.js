export const WEB3_TOPICS = [
  {
    id: 'json-forms',
    name: 'JSON and Forms',
    area: 'APIs and data',
    short: 'Send, validate and display structured data safely.',
    summary: 'JSON is the text format most web APIs use to move structured data. Forms are how users send data in. Getting both right means strict parsing, validation on the server, and clear error handling in the interface.',
    visuals: [
      { type: 'flow', cap: 'Life of a form submission', steps: [
        { t: 'User fills the form', s: 'labels, correct input types' },
        { t: 'Client validation', s: 'fast feedback, not security' },
        { t: 'Submit', s: 'disable the button, show progress' },
        { t: 'Server validation', s: 'the only check you can trust' },
        { t: 'Response', s: '2xx success or 4xx with field errors' },
        { t: 'UI result', s: 'show errors next to fields, keep input' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Three common request body formats', layers: [
        { t: 'application/x-www-form-urlencoded', s: 'default for simple HTML forms, key=value pairs' },
        { t: 'multipart/form-data', s: 'needed for file uploads, parts separated by a boundary' },
        { t: 'application/json', s: 'what fetch usually sends for API calls' },
      ] },
    ],
    ideas: [
      'JSON rules: keys and strings use double quotes, no trailing commas, no comments, and no undefined, functions or NaN.',
      'JSON.parse throws on invalid input, so wrap it in try/catch whenever the data comes from outside your code.',
      'JavaScript numbers are 64-bit floats. Integers above 2^53 - 1 lose precision, so send very large IDs as strings.',
      'JSON has no date type. Send dates as ISO 8601 strings (for example 2026-12-18T09:30:00Z) and convert on the client.',
      'Client validation is for user experience. Server validation is for safety, because anyone can call your API without your form.',
      'Use label elements tied to inputs, the right input type and autocomplete values. They fix mobile keyboards, autofill and accessibility at once.',
      'To upload files with fetch, pass a FormData object and do not set the Content-Type header yourself, so the browser adds the multipart boundary.',
    ],
    usedWhen: [
      'Every API call and every screen that collects user input.',
    ],
    avoidWhen: [
      'Building JSON by joining strings. Use JSON.stringify so quotes and special characters are escaped correctly.',
    ],
    qa: [
      { q: 'If the browser already validates, why validate again on the server?', a: 'Because a client can be bypassed with curl, a script or edited HTML. Server-side validation is the real gate. Client validation only makes the experience faster and friendlier.' },
      { q: 'How do I stop users submitting a form twice?', a: 'Disable the submit button while the request is in flight and, for operations that must not repeat, send an idempotency key so the server ignores duplicates.' },
      { q: 'Why did my uploaded file arrive empty or broken?', a: 'A common cause is setting Content-Type to multipart/form-data by hand, which omits the boundary. Let the browser set it when you send FormData.' },
      { q: 'How should validation errors be shaped?', a: 'Return 400 or 422 with a consistent body that maps field names to messages, so the UI can place each message next to the right input.' },
    ],
    pitfalls: [
      'Clearing the form on error so the user must retype everything.',
      'Trusting hidden fields or client-computed prices.',
      'Showing raw server error text to users.',
    ],
  },
  {
    id: 'devtools',
    name: 'Browser DevTools',
    area: 'Quality',
    short: 'Elements, Console, Network, Sources, Performance and Application panels.',
    summary: 'Browser DevTools let you inspect the live page: its markup, styles, requests, running code, performance and stored data. Knowing which panel answers which question is the fastest way to debug front-end problems.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'Which panel answers which question', layers: [
        { t: 'Elements', s: 'what is the DOM and which CSS rules apply? Use the Computed and Styles panes' },
        { t: 'Console', s: 'errors, warnings and a place to run JavaScript against the page' },
        { t: 'Network', s: 'which requests ran, status, size, timing and headers' },
        { t: 'Sources', s: 'breakpoints, step through code, watch variables' },
        { t: 'Performance', s: 'record a timeline to find long tasks and slow rendering' },
        { t: 'Application', s: 'cookies, local storage, service workers and cache' },
      ] },
      { type: 'flow', cap: 'A reliable debugging loop', steps: [
        { t: 'Reproduce', s: 'make it fail on purpose' },
        { t: 'Isolate', s: 'narrow to one request, element or function' },
        { t: 'Hypothesize', s: 'what could cause this?' },
        { t: 'Inspect', s: 'check the evidence in a panel' },
        { t: 'Fix and verify', s: 'repeat the original steps' },
      ] },
    ],
    ideas: [
      'In Network, check the status code, the request payload, the response body and the timing breakdown. Throttling simulates slow connections, and Disable cache avoids stale results while the panel is open.',
      'Breakpoints beat console.log for complex bugs: you can inspect every variable at that moment and step line by line. Conditional breakpoints and logpoints reduce noise.',
      'In Elements, the Computed pane shows the final value of a property and which rule won, which solves most why is my style not applied problems.',
      'The Console reports CORS failures, but the cause is usually in the Network tab: look for a failed preflight OPTIONS request and the missing response headers.',
      'Memory panel heap snapshots, taken before and after an action, reveal objects that are never released (leaks).',
      'Lighthouse audits performance, accessibility, best practices and SEO, and gives a prioritized list.',
      'Device mode emulates screen sizes, touch and network, but a real device still finds problems an emulator misses.',
    ],
    usedWhen: [
      'Any front-end bug, slow page, failed request or layout problem.',
    ],
    qa: [
      { q: 'A request fails with a CORS error. Where do I look?', a: 'Open the Network tab, find the failing request and its preflight (OPTIONS) request, and check the response headers such as Access-Control-Allow-Origin. The fix is on the server, because CORS is the server opting in.' },
      { q: 'My CSS rule is ignored. How do I find out why?', a: 'Select the element, check the Styles pane for the rule being crossed out, and use the Computed pane to see which rule won. The usual causes are specificity, a typo, or a rule that never matched the element.' },
      { q: 'How do I find what makes a page janky?', a: 'Record in the Performance panel while reproducing the problem, then look for long tasks (over about 50 ms) on the main thread and expand them to see which function is responsible.' },
    ],
    pitfalls: [
      'Debugging with a warm cache and missing loading problems real users see.',
      'Leaving console.log calls and debugger statements in production code.',
    ],
  },
  {
    id: 'npm-packages',
    name: 'npm and Package Management',
    area: 'Tooling',
    short: 'package.json, lockfiles, semantic versioning and supply chain safety.',
    summary: 'A package manager installs the libraries your project depends on and the libraries those depend on. Understanding versions, lockfiles and trust keeps builds reproducible and safe.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'Semantic versioning: MAJOR.MINOR.PATCH', layers: [
        { t: 'MAJOR (2.0.0)', s: 'breaking changes' },
        { t: 'MINOR (1.3.0)', s: 'new features, backward compatible' },
        { t: 'PATCH (1.2.4)', s: 'bug fixes, backward compatible' },
      ] },
      { type: 'compare', cap: 'Version ranges in package.json', left: { title: 'Caret and tilde', items: ['^1.2.3 allows 1.2.3 up to below 2.0.0', '~1.2.3 allows 1.2.3 up to below 1.3.0', 'For 0.x versions, ^0.2.3 allows only below 0.3.0'] }, right: { title: 'Exact and lockfile', items: ['1.2.3 pins one version', 'The lockfile records the exact resolved version of every package, including transitive ones', 'Commit the lockfile so everyone installs the same tree'] } },
    ],
    ideas: [
      'package.json states what you want (ranges). The lockfile (package-lock.json, yarn.lock or pnpm-lock.yaml) records exactly what was installed.',
      'npm install may update the lockfile within your ranges. npm ci installs strictly from the lockfile and fails on a mismatch, which is what CI should use.',
      'dependencies are needed at runtime. devDependencies are only for building and testing. peerDependencies declare what a library expects the host project to provide.',
      'Every dependency is code you run and trust, and each one brings its own transitive dependencies. Fewer dependencies mean less risk and a smaller bundle.',
      'Supply chain attacks include typosquatting, hijacked maintainer accounts and malicious install scripts. Check package names, review new dependencies and run npm audit, then keep updates small and regular.',
      'Scripts in package.json (build, test, start) are the standard entry points for a project.',
      'Check licenses before depending on a package in commercial work.',
    ],
    usedWhen: [
      'Every JavaScript or TypeScript project, and the same ideas apply to pip, Maven, Cargo and other ecosystems.',
    ],
    avoidWhen: [
      'Adding a large library for something a few lines of code can do.',
    ],
    qa: [
      { q: 'Why commit the lockfile?', a: 'So every developer and every CI run installs identical versions. Without it, a new minor release of a transitive dependency can change behavior between two installs.' },
      { q: 'What is the difference between npm install and npm ci?', a: 'npm install resolves ranges and may modify the lockfile. npm ci deletes node_modules and installs exactly what the lockfile says, which is faster and reproducible for automated builds.' },
      { q: 'A package update broke my build. What now?', a: 'Read its changelog, pin or roll back to the last working version through the lockfile, and upgrade deliberately later with tests. Major versions can contain breaking changes by definition.' },
      { q: 'What is a transitive dependency?', a: 'A package that your dependency depends on. You did not choose it directly, but it still runs in your app and can carry vulnerabilities.' },
    ],
    pitfalls: [
      'Ignoring audit warnings for months until upgrades become huge.',
      'Running install scripts from packages you have not looked at.',
      'Mixing package managers in one project so lockfiles disagree.',
    ],
  },
];