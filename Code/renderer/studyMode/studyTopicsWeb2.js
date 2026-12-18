export const WEB2_TOPICS = [
  {
    id: 'typescript-types',
    name: 'TypeScript and the Type System',
    area: 'Web foundations',
    short: 'Static types, unions, narrowing, generics and what types cannot do.',
    summary: 'TypeScript adds a static type checker on top of JavaScript. Types are checked at build time and erased at runtime, so they catch mistakes early but do not validate data that arrives while the program runs.',
    visuals: [
      { type: 'flow', cap: 'From TypeScript to the browser', steps: [
        { t: '.ts source', s: 'with type annotations' },
        { t: 'Type checker', s: 'reports errors, never runs code' },
        { t: 'Compiler', s: 'removes types' },
        { t: 'JavaScript', s: 'runs in browser or Node' },
      ] },
      { type: 'compare', cap: 'any vs unknown', left: { title: 'any', items: ['Turns type checking off for that value', 'Errors appear only at runtime', 'Spreads silently through the code'] }, right: { title: 'unknown', items: ['Accepts any value', 'You must narrow it before using it', 'Safe choice for data you do not control'] } },
    ],
    ideas: [
      'TypeScript is structurally typed: two types are compatible if their shapes match, regardless of their names.',
      'Union types (string | number) plus narrowing (typeof, in, discriminated unions with a kind field) let the compiler follow your checks.',
      'Generics let one function or type work over many types while keeping the relationship between input and output.',
      'Turn on strict mode. It enables strictNullChecks and other settings that catch most real bugs.',
    ],
    usedWhen: [
      'Medium and large codebases, shared libraries and teams, where refactoring safely matters.',
      'Describing API contracts between frontend and backend.',
    ],
    avoidWhen: [
      'Trusting types for data from the network or user input. Validate at runtime with a schema library, then infer the type from it.',
    ],
    qa: [
      { q: 'Why can a typed program still crash on bad data?', a: 'Types are erased at runtime. A JSON response may not match the type you declared, and the compiler cannot know. Validate external data at the boundary.' },
      { q: 'interface or type?', a: 'Both describe object shapes. Interfaces can be extended and merged by declaration. Type aliases can also express unions, tuples and mapped types. Pick one convention per project.' },
      { q: 'What is a discriminated union?', a: 'A union where each member has a literal field (for example kind: "circle") that the compiler uses to narrow to the right member inside a switch.' },
    ],
    pitfalls: [
      'Using any or type assertions (as) to silence errors instead of fixing them.',
      'Leaving strict mode off.',
    ],
  },
  {
    id: 'sql-basics',
    name: 'SQL Fundamentals',
    area: 'APIs and data',
    short: 'SELECT, JOIN, GROUP BY, NULL behavior and query order.',
    summary: 'SQL describes what data you want, and the database decides how to get it. Knowing joins, grouping and how NULL behaves covers most everyday queries.',
    visuals: [
      { type: 'flow', cap: 'Logical order a query is evaluated in', steps: [
        { t: 'FROM + JOIN', s: 'build the row set' },
        { t: 'WHERE', s: 'filter rows' },
        { t: 'GROUP BY', s: 'form groups' },
        { t: 'HAVING', s: 'filter groups' },
        { t: 'SELECT', s: 'compute columns' },
        { t: 'ORDER BY + LIMIT', s: 'sort and cut' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Join types', layers: [
        { t: 'INNER JOIN', s: 'only rows with a match on both sides' },
        { t: 'LEFT JOIN', s: 'all left rows, NULL where the right has no match' },
        { t: 'RIGHT JOIN', s: 'mirror of left join' },
        { t: 'FULL OUTER JOIN', s: 'all rows from both, matched where possible' },
      ] },
    ],
    ideas: [
      'WHERE filters rows before grouping. HAVING filters groups after aggregation.',
      'NULL means unknown. NULL = NULL is not true, so use IS NULL. Comparisons with NULL yield unknown, and WHERE keeps only true rows.',
      'Aggregate functions (COUNT, SUM, AVG, MIN, MAX) collapse rows. COUNT(*) counts rows, COUNT(col) skips NULLs.',
      'Use parameterized queries from application code, never string concatenation.',
    ],
    usedWhen: [
      'Any relational database: PostgreSQL, MySQL, SQLite, SQL Server.',
      'Reporting, filtering and combining related tables.',
    ],
    qa: [
      { q: 'What is the N+1 query problem?', a: 'Loading a list with one query and then running one extra query per item, for example fetching 100 orders and then each customer separately. Fix it with a join, an IN query or the ORM eager loading option.' },
      { q: 'WHERE vs HAVING?', a: 'WHERE runs before grouping and cannot use aggregates. HAVING runs after grouping and can, for example HAVING COUNT(*) > 5.' },
      { q: 'Why does NOT IN return nothing when the list contains NULL?', a: 'Comparing a value with NULL is unknown, so the whole NOT IN condition is never true. Use NOT EXISTS or filter out NULLs.' },
    ],
    pitfalls: [
      'SELECT * in production code, which fetches unused columns and breaks when schemas change.',
      'Missing a join condition, producing a huge cross product.',
    ],
  },
  {
    id: 'sql-transactions',
    name: 'Transactions, ACID and Isolation Levels',
    area: 'Data',
    short: 'Atomicity, consistency, isolation, durability and concurrency anomalies.',
    summary: 'A transaction groups several operations so they succeed or fail together. Isolation levels control how much concurrent transactions can see of each other, trading safety for speed.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'ACID', layers: [
        { t: 'Atomicity', s: 'all steps happen or none do' },
        { t: 'Consistency', s: 'constraints hold before and after' },
        { t: 'Isolation', s: 'concurrent transactions do not corrupt each other' },
        { t: 'Durability', s: 'committed data survives a crash' },
      ] },
      { type: 'compare', cap: 'Anomalies the SQL standard describes', left: { title: 'Read problems', items: ['Dirty read: seeing uncommitted data', 'Non-repeatable read: same row changes between two reads', 'Phantom read: a repeated query returns new rows'] }, right: { title: 'Levels, weakest to strongest', items: ['Read uncommitted', 'Read committed', 'Repeatable read', 'Serializable'] } },
    ],
    ideas: [
      'Higher isolation prevents more anomalies but can reduce concurrency or cause retries.',
      'Defaults differ by database: PostgreSQL defaults to read committed and MySQL InnoDB to repeatable read. Check your own database documentation.',
      'MVCC (multi-version concurrency control) lets readers see a snapshot without blocking writers.',
      'Lost updates are prevented with row locks (SELECT ... FOR UPDATE), optimistic version columns, or atomic updates like SET balance = balance - 10.',
      'Keep transactions short. Long ones hold locks and snapshots.',
    ],
    usedWhen: [
      'Money, inventory, bookings and any multi-row change that must stay consistent.',
    ],
    avoidWhen: [
      'Wrapping slow network calls inside a transaction.',
    ],
    qa: [
      { q: 'How do I prevent two users buying the last item?', a: 'Make the check and the decrement one atomic statement (UPDATE stock SET qty = qty - 1 WHERE id = ? AND qty > 0) and check the affected row count, or lock the row with SELECT ... FOR UPDATE inside a transaction.' },
      { q: 'Optimistic or pessimistic locking?', a: 'Optimistic uses a version column and retries on conflict, good when conflicts are rare. Pessimistic locks rows up front, good when conflicts are frequent and retries are costly.' },
      { q: 'What is a deadlock?', a: 'Two transactions each hold a lock the other needs. The database detects it and aborts one, so the application must be ready to retry. Access rows in a consistent order to reduce them.' },
    ],
    pitfalls: [
      'Assuming default isolation prevents every race.',
      'Not handling serialization failures with a retry.',
    ],
  },
  {
    id: 'git-workflow',
    name: 'Git Workflow and Code Review',
    area: 'Tooling',
    short: 'Branching, merge vs rebase, small commits and pull requests.',
    summary: 'Git records history as a graph of commits. A good workflow uses short-lived branches, small focused commits and reviewed pull requests so main stays releasable.',
    visuals: [
      { type: 'flow', cap: 'Typical feature flow', steps: [
        { t: 'Branch', s: 'from up-to-date main' },
        { t: 'Commit', s: 'small, one purpose each' },
        { t: 'Push + PR', s: 'open for review' },
        { t: 'Review + CI', s: 'feedback, tests pass' },
        { t: 'Merge', s: 'into main' },
      ] },
      { type: 'compare', cap: 'Integrating changes', left: { title: 'Merge', items: ['Keeps true history with a merge commit', 'Safe on shared branches', 'History can look branchy'] }, right: { title: 'Rebase', items: ['Replays your commits on top of the target', 'Linear, tidy history', 'Rewrites commits, so never rebase shared history'] } },
    ],
    ideas: [
      'A commit message should say what changed and why. Keep the subject line short.',
      'Trunk-based development merges small changes to main often, usually behind feature flags. Long-lived branches create painful merges.',
      'git reflog can recover commits that look lost. git revert undoes a commit with a new commit, which is safe on shared branches.',
      'Good reviews check correctness, tests, readability and risk, and stay kind and specific.',
    ],
    usedWhen: [
      'Every team project.',
    ],
    qa: [
      { q: 'Merge or rebase?', a: 'Rebase your own local branch to keep it current and tidy. Merge when integrating shared work. Never rebase commits others already pulled.' },
      { q: 'How do I undo a pushed commit?', a: 'Use git revert, which adds a new commit that reverses it. Resetting and force pushing rewrites shared history and breaks teammates.' },
      { q: 'What makes a good pull request?', a: 'Small, one concern, clear description of the why, tests, and screenshots when the UI changes. Small PRs get faster and better reviews.' },
    ],
    pitfalls: [
      'Giant pull requests that nobody reads properly.',
      'Committing secrets or build output. Add them to .gitignore, and rotate any leaked secret.',
    ],
  },
  {
    id: 'state-management',
    name: 'Frontend State Management',
    area: 'Frontend architecture',
    short: 'Local, shared and server state, and where each belongs.',
    summary: 'State is data that changes over time and drives the UI. Most complexity comes from putting the wrong kind of state in the wrong place.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'Kinds of state, keep each as close to use as possible', layers: [
        { t: 'URL state', s: 'filters, page, selected item, so links can be shared' },
        { t: 'Server state', s: 'data owned by the backend, cached on the client' },
        { t: 'Shared client state', s: 'theme, current user, cart, used across screens' },
        { t: 'Local component state', s: 'input text, open or closed' },
      ] },
      { type: 'flow', cap: 'Unidirectional data flow', steps: [
        { t: 'User action', s: 'click' },
        { t: 'Update state', s: 'reducer or setter' },
        { t: 'Render', s: 'UI is a function of state' },
      ] },
    ],
    ideas: [
      'Server state has its own problems: caching, refetching, staleness, retries. Libraries such as TanStack Query or SWR handle them so you do not hand-roll them in a global store.',
      'Derive values from state instead of storing copies. Duplicated state drifts out of sync.',
      'Lift state up only as far as needed. Reach for a global store when many distant components share the same data.',
      'Optimistic updates show the result immediately and roll back if the server rejects it.',
    ],
    usedWhen: [
      'Any interactive UI beyond a static page.',
    ],
    avoidWhen: [
      'Putting everything into one global store by default.',
    ],
    qa: [
      { q: 'Do I need Redux or a global store?', a: 'Often no. Local state, URL state and a server-state library cover most apps. Use a store when many unrelated components need the same client state and updates are complex.' },
      { q: 'What is prop drilling and how do I fix it?', a: 'Passing props through many layers that do not use them. Fix it with composition (pass children or slots), context for truly shared values, or a store.' },
      { q: 'Why not store derived data?', a: 'Because you must update every copy whenever the source changes. Compute it during render or memoize it.' },
    ],
    pitfalls: [
      'Storing server data in a global store and writing manual caching code.',
      'Mutating state directly instead of creating new values.',
    ],
  },
  {
    id: 'web-performance',
    name: 'Web Performance and Core Web Vitals',
    area: 'Frontend architecture',
    short: 'LCP, INP, CLS, bundle size, images and caching.',
    summary: 'Performance is how fast a page loads and responds as the user feels it. Core Web Vitals are Google measured user-centric metrics: loading (LCP), interactivity (INP) and visual stability (CLS).',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'Core Web Vitals and commonly cited good thresholds', layers: [
        { t: 'LCP: Largest Contentful Paint', s: 'how fast the main content shows. Good is 2.5 s or less' },
        { t: 'INP: Interaction to Next Paint', s: 'how fast the page reacts to input. Good is 200 ms or less' },
        { t: 'CLS: Cumulative Layout Shift', s: 'how much the layout jumps. Good is 0.1 or less' },
      ] },
      { type: 'flow', cap: 'What delays the first paint', steps: [
        { t: 'Server response', s: 'TTFB' },
        { t: 'Render-blocking CSS and JS', s: 'must load first' },
        { t: 'Hero image or text', s: 'LCP element' },
        { t: 'JS executes', s: 'hydration, event handlers' },
      ] },
    ],
    ideas: [
      'Measure first with Lighthouse for lab data and real user monitoring for field data. Fix what the numbers show.',
      'Ship less JavaScript: code splitting, lazy loading routes, tree shaking, removing unused dependencies.',
      'Images: modern formats (WebP, AVIF), correct sizes with srcset, lazy loading below the fold, and width and height attributes to avoid layout shift.',
      'Long tasks over about 50 ms block the main thread and hurt INP. Break up work or move it to a worker.',
      'Cache static assets with long lifetimes and content-hashed file names, and serve them from a CDN.',
    ],
    usedWhen: [
      'Public sites where speed affects conversion and search ranking.',
      'Low-end devices and slow networks.',
    ],
    avoidWhen: [
      'Micro-optimizing before measuring.',
    ],
    qa: [
      { q: 'How do I improve LCP?', a: 'Make the server fast, preload the LCP image or font, avoid render-blocking resources, compress and size images correctly, and use a CDN.' },
      { q: 'What causes layout shift?', a: 'Images or ads without reserved space, late-loading fonts that change text size, and content injected above existing content. Reserve space and use font-display settings.' },
      { q: 'Lab data or field data?', a: 'Lab tests are repeatable for debugging. Field data from real users shows what people actually experience across devices and networks. Use both.' },
    ],
    pitfalls: [
      'Huge unoptimized images.',
      'Third-party scripts that block the main thread.',
    ],
  },
  {
    id: 'websockets-realtime',
    name: 'Real-time: WebSockets, SSE and Polling',
    area: 'Real-time',
    short: 'Choosing between polling, server-sent events and WebSockets.',
    summary: 'Plain HTTP is request and response. Real-time features need the server to push updates, and there are three common ways to do it.',
    visuals: [
      { type: 'compare', cap: 'Pull vs push', left: { title: 'Polling', items: ['Client asks again every N seconds', 'Simple and works everywhere', 'Wasteful and delayed'] }, right: { title: 'Push', items: ['Server sends when something changes', 'Low latency', 'Needs a long-lived connection'] } },
      { type: 'layers', dir: 'none', cap: 'Pick by direction and need', layers: [
        { t: 'Short or long polling', s: 'rare updates, simplest to build' },
        { t: 'Server-Sent Events (SSE)', s: 'one-way server to client over HTTP, auto-reconnect, text only' },
        { t: 'WebSocket', s: 'two-way full duplex after an HTTP upgrade, chat, games, collaboration' },
      ] },
    ],
    ideas: [
      'A WebSocket starts as an HTTP request that upgrades (status 101) to a persistent two-way connection.',
      'SSE is simpler than WebSockets when you only need server-to-client updates such as notifications or progress.',
      'Connections drop. Add heartbeats (ping and pong), reconnection with backoff and a way to resume missed messages.',
      'Scaling many open connections needs sticky routing or a pub/sub backend such as Redis so any server can reach any client.',
    ],
    usedWhen: [
      'Chat, live dashboards, collaborative editing, multiplayer games, notifications.',
    ],
    avoidWhen: [
      'Updates are rare. Polling or a refresh is enough.',
    ],
    qa: [
      { q: 'WebSocket or SSE?', a: 'Choose SSE if data flows only from server to client, since it is simpler and reconnects automatically. Choose WebSocket when the client also sends frequent messages or you need binary data.' },
      { q: 'How do I scale WebSockets across servers?', a: 'Each connection lives on one server, so use a shared pub/sub channel (for example Redis) to broadcast between servers, and a load balancer that supports long-lived connections.' },
      { q: 'How do I handle disconnects?', a: 'Detect with heartbeats, reconnect with exponential backoff and jitter, and use message IDs so the client can ask for what it missed.' },
    ],
    pitfalls: [
      'Not authenticating the connection on upgrade.',
      'Leaking connections without cleanup.',
    ],
  },
  {
    id: 'cicd',
    name: 'CI/CD and Safe Releases',
    area: 'Delivery',
    short: 'Pipelines, deployment strategies, feature flags and rollback.',
    summary: 'Continuous integration builds and tests every change automatically. Continuous delivery keeps the main branch always releasable, and continuous deployment ships every passing change to production automatically.',
    visuals: [
      { type: 'flow', cap: 'A typical pipeline', steps: [
        { t: 'Commit', s: 'push or pull request' },
        { t: 'Build', s: 'compile, bundle' },
        { t: 'Test', s: 'unit, integration, lint' },
        { t: 'Package', s: 'artifact or image' },
        { t: 'Deploy', s: 'staging then production' },
        { t: 'Verify', s: 'health checks, monitoring' },
      ] },
      { type: 'compare', cap: 'Deployment strategies', left: { title: 'Blue-green and rolling', items: ['Blue-green: two environments, switch traffic at once', 'Rolling: replace instances gradually', 'Fast rollback by switching back'] }, right: { title: 'Canary and flags', items: ['Canary: send a small share of traffic to the new version first', 'Feature flags: deploy code turned off, enable later', 'Limits blast radius'] } },
    ],
    ideas: [
      'Build once and promote the same artifact through environments. Rebuilding per environment hides differences.',
      'Keep the pipeline fast. Slow pipelines get skipped or ignored.',
      'Database migrations must be backward compatible with the old code during rollout (expand, then migrate, then contract).',
      'Store secrets in a secret manager or the CI secret store, never in the repository.',
    ],
    usedWhen: [
      'Any team shipping regularly.',
    ],
    qa: [
      { q: 'Continuous delivery or continuous deployment?', a: 'Delivery means every change is ready to release, with a human choosing when. Deployment releases every passing change automatically.' },
      { q: 'How do I roll back safely?', a: 'Keep the previous artifact, make migrations backward compatible, and prefer a feature-flag switch or traffic switch over redeploying under pressure.' },
      { q: 'What are feature flags good for?', a: 'Separating deploy from release: ship code dark, enable for a few users, and turn it off instantly if it misbehaves. Remove old flags to avoid clutter.' },
    ],
    pitfalls: [
      'Flaky tests that teach people to ignore red builds.',
      'Manual production steps nobody documented.',
    ],
  },
  {
    id: 'docker-basics',
    name: 'Docker and Containers',
    area: 'Delivery',
    short: 'Images, containers, layers, volumes and multi-stage builds.',
    summary: 'A container packages an application with its dependencies and runs it isolated from other processes on the same host. An image is the read-only template, and a container is a running instance of it.',
    visuals: [
      { type: 'compare', cap: 'Container vs virtual machine', left: { title: 'Container', items: ['Shares the host kernel', 'Starts in seconds, small', 'Isolation through namespaces and cgroups'] }, right: { title: 'Virtual machine', items: ['Runs its own full operating system', 'Heavier, slower to start', 'Stronger isolation boundary'] } },
      { type: 'layers', cap: 'Image layers, each Dockerfile step adds one', layers: [
        { t: 'CMD / ENTRYPOINT', s: 'what runs at start' },
        { t: 'COPY application code', s: 'changes often, keep near the top' },
        { t: 'RUN install dependencies', s: 'cached when the dependency files are unchanged' },
        { t: 'Base image', s: 'for example a slim Node or Python image' },
      ] },
    ],
    ideas: [
      'Layer caching: put rarely changing steps first (install dependencies) and frequently changing ones last (copy source).',
      'Multi-stage builds compile in one stage and copy only the output into a small final image.',
      'Container filesystems are ephemeral. Persist data with volumes or external storage.',
      'Run as a non-root user, pin base image versions and scan images for vulnerabilities.',
      'Docker Compose describes several containers (app, database, cache) for local development. Kubernetes orchestrates containers across many machines.',
    ],
    usedWhen: [
      'Reproducible environments, consistent dev and production, deploying to cloud platforms.',
    ],
    avoidWhen: [
      'Storing important data inside a container with no volume.',
    ],
    qa: [
      { q: 'Image vs container?', a: 'An image is the immutable package. A container is a running process created from an image, with its own writable layer.' },
      { q: 'Why is my image huge?', a: 'Large base image, build tools left in the final image, or cached files. Use a slim base, multi-stage builds and a .dockerignore file.' },
      { q: 'Why do secrets not belong in the image?', a: 'Anyone with the image can read its layers, even if a later step deletes the file. Pass secrets at runtime.' },
    ],
    pitfalls: [
      'Using the latest tag, which makes builds non-reproducible.',
      'Running everything as root.',
    ],
  },
  {
    id: 'cdn-edge',
    name: 'CDN and Edge Delivery',
    area: 'Scaling',
    short: 'Serving content from locations near the user.',
    summary: 'A content delivery network stores copies of content on servers around the world. Users get responses from a nearby edge server, which lowers latency and takes load off your origin.',
    visuals: [
      { type: 'flow', cap: 'Request through a CDN', steps: [
        { t: 'User', s: 'requests a file' },
        { t: 'Nearest edge', s: 'cache lookup' },
        { t: 'Hit', s: 'served immediately' },
        { t: 'Miss', s: 'edge fetches from origin' },
        { t: 'Cache + respond', s: 'stored for next users' },
      ] },
    ],
    ideas: [
      'Control caching with Cache-Control headers: max-age for browsers, s-maxage for shared caches.',
      'Use content-hashed file names (app.3f9a1c.js) with long lifetimes, so updates never need purging.',
      'Purge or invalidate by URL or tag when content must change before expiry.',
      'Edge functions run small pieces of code at the edge for redirects, A/B tests, personalization and auth checks.',
      'CDNs also absorb traffic spikes and help against DDoS attacks, and terminate TLS close to users.',
    ],
    usedWhen: [
      'Static assets, images, video and downloads.',
      'Global audiences, and cacheable API responses.',
    ],
    avoidWhen: [
      'Caching personalized or private responses under a shared key. Use Vary or bypass the cache.',
    ],
    qa: [
      { q: 'How do I update cached files immediately?', a: 'Best: change the file name with a content hash so the URL is new. Otherwise purge the URL at the CDN, and note browsers may keep their own copy until max-age expires.' },
      { q: 'What is the cache hit ratio?', a: 'The share of requests answered from cache. A higher ratio means less origin load and lower latency. Improve it with longer lifetimes and consistent URLs, and by ignoring useless query parameters in the cache key.' },
      { q: 'What does stale-while-revalidate do?', a: 'It lets a cache serve a stale copy immediately while it fetches a fresh one in the background, keeping responses fast.' },
    ],
    pitfalls: [
      'Caching responses with Set-Cookie or user data.',
      'Forgetting the CDN when debugging stale content.',
    ],
  },
  {
    id: 'rate-limiting',
    name: 'Rate Limiting',
    area: 'Scaling',
    short: 'Token bucket, sliding window and protecting services.',
    summary: 'Rate limiting caps how many requests a client can make in a period. It protects services from abuse, accidents and noisy neighbors, and keeps costs predictable.',
    visuals: [
      { type: 'flow', cap: 'Token bucket', steps: [
        { t: 'Bucket', s: 'holds up to N tokens' },
        { t: 'Refill', s: 'tokens added at a steady rate' },
        { t: 'Request', s: 'takes one token' },
        { t: 'Empty?', s: 'reject with 429' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Algorithms', layers: [
        { t: 'Fixed window', s: 'simple counter per minute, but allows a burst at window boundaries' },
        { t: 'Sliding window', s: 'smoother, counts requests over the last N seconds' },
        { t: 'Token bucket', s: 'allows controlled bursts and a steady average' },
        { t: 'Leaky bucket', s: 'smooths output to a constant rate' },
      ] },
    ],
    ideas: [
      'Return HTTP 429 Too Many Requests, and a Retry-After header so clients know when to try again.',
      'Choose the key carefully: API key, user ID or IP. IP alone punishes shared networks.',
      'Distributed limits need shared state, commonly Redis with atomic operations.',
      'Clients should respond with exponential backoff and jitter.',
    ],
    usedWhen: [
      'Public APIs, login endpoints, expensive operations, multi-tenant systems.',
    ],
    qa: [
      { q: 'Token bucket or fixed window?', a: 'Fixed window is easiest but a client can send double the limit across a boundary. Token bucket allows short bursts yet enforces an average rate, which suits most APIs.' },
      { q: 'Where should the limiter run?', a: 'At the edge or API gateway for coarse protection, plus in the service for per-user or per-resource rules.' },
      { q: 'What is the difference between rate limiting and load shedding?', a: 'Rate limiting restricts individual clients to fair shares. Load shedding drops some work when the whole system is overloaded, to keep the rest healthy.' },
    ],
    pitfalls: [
      'Limits that apply to everyone equally so one abuser blocks all.',
      'No way for good clients to see their remaining quota.',
    ],
  },
  {
    id: 'resilience-patterns',
    name: 'Resilience: Timeouts, Retries, Circuit Breakers',
    area: 'Architecture',
    short: 'Surviving failures of the things you depend on.',
    summary: 'Any call over a network can fail or hang. Resilience patterns stop a failing dependency from taking down everything that calls it.',
    visuals: [
      { type: 'flow', cap: 'Circuit breaker states', steps: [
        { t: 'Closed', s: 'calls pass, failures counted' },
        { t: 'Open', s: 'too many failures, calls fail fast' },
        { t: 'Half-open', s: 'after a wait, allow a few test calls' },
        { t: 'Closed again', s: 'if tests succeed' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Defense in layers', layers: [
        { t: 'Timeouts', s: 'never wait forever' },
        { t: 'Retries with backoff and jitter', s: 'only for safe, idempotent calls' },
        { t: 'Circuit breaker', s: 'stop hammering a failing service' },
        { t: 'Bulkheads', s: 'separate pools so one slow dependency cannot use all threads' },
        { t: 'Fallbacks', s: 'cached or degraded response' },
      ] },
    ],
    ideas: [
      'Always set a timeout. Missing timeouts are a leading cause of cascading failures.',
      'Retries multiply load. Use exponential backoff with jitter, cap the attempts, and only retry operations that are safe to repeat.',
      'Graceful degradation: show cached or partial data instead of an error page.',
      'Health checks and load shedding keep an overloaded service from collapsing completely.',
    ],
    usedWhen: [
      'Service-to-service calls, calls to third-party APIs, anywhere one failure could spread.',
    ],
    qa: [
      { q: 'Why add jitter to retries?', a: 'Without it, many clients retry at the same moments and create synchronized waves of load (a thundering herd). Randomizing the delay spreads them out.' },
      { q: 'What is a cascading failure?', a: 'One slow or failing component makes its callers wait and pile up, exhausting their resources, which then makes their callers fail, and so on up the chain.' },
      { q: 'When must I not retry?', a: 'When the operation is not idempotent and has no idempotency key, or when the error is a client error such as 400 that will never succeed.' },
    ],
    pitfalls: [
      'Retrying at every layer, multiplying attempts.',
      'No fallback and no alerting when the breaker opens.',
    ],
  },
  {
    id: 'incident-response',
    name: 'Incident Response and Postmortems',
    area: 'Reliability',
    short: 'Detect, mitigate, communicate, learn.',
    summary: 'An incident is an unplanned event that harms service. Good response restores service first, finds the root cause second, and turns the lesson into lasting fixes.',
    visuals: [
      { type: 'flow', cap: 'Incident lifecycle', steps: [
        { t: 'Detect', s: 'alert or report' },
        { t: 'Triage', s: 'severity, owner' },
        { t: 'Mitigate', s: 'rollback, disable, scale' },
        { t: 'Resolve', s: 'service healthy' },
        { t: 'Postmortem', s: 'blameless review' },
        { t: 'Follow up', s: 'action items done' },
      ] },
    ],
    ideas: [
      'Mitigate before you diagnose. Rolling back a recent change or turning off a feature flag is usually faster than finding the bug.',
      'Name an incident commander, keep one communication channel and post regular status updates.',
      'Track MTTD (time to detect) and MTTR (time to restore), and error budgets from your SLOs.',
      'Blameless postmortems ask what in the system allowed the mistake, not who made it. They include a timeline, impact, causes and concrete action items with owners.',
    ],
    usedWhen: [
      'Any production system with users.',
    ],
    qa: [
      { q: 'What goes in a postmortem?', a: 'Summary and impact, a timeline, root and contributing causes, what went well and badly, and action items with owners and dates.' },
      { q: 'Why blameless?', a: 'People hide mistakes when punished, so you learn nothing. Treating errors as system weaknesses leads to guardrails that prevent repeats.' },
      { q: 'What makes a good alert?', a: 'It signals user-visible harm, is urgent, has a clear owner and links to a runbook. Noisy alerts get ignored.' },
    ],
    pitfalls: [
      'Debugging in production while the outage continues instead of mitigating.',
      'Action items that are never tracked to completion.',
    ],
  },
];