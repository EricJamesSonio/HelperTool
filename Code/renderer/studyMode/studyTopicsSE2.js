export const SE2_TOPICS = [
  {
    id: 'data-structures',
    name: 'Core Data Structures',
    area: 'Computer science basics',
    short: 'Arrays, hash maps, stacks, queues, heaps, trees and graphs.',
    summary: 'A data structure organizes data so that specific operations are cheap. Choosing the right one is often the difference between a fast and a slow solution.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'What each is best at (typical costs)', layers: [
        { t: 'Array / dynamic array', s: 'index O(1), insert in the middle O(n), append amortized O(1)' },
        { t: 'Hash map / set', s: 'lookup, insert, delete O(1) average, no ordering' },
        { t: 'Stack (LIFO) and queue (FIFO)', s: 'push and pop O(1), undo, parsing, BFS, task queues' },
        { t: 'Heap / priority queue', s: 'peek min or max O(1), insert and remove O(log n)' },
        { t: 'Balanced search tree', s: 'search, insert, delete O(log n), keeps keys sorted' },
        { t: 'Graph', s: 'nodes and edges, adjacency list or matrix, BFS and DFS' },
      ] },
    ],
    ideas: [
      'Linked lists give cheap insert and delete at a known node but slow random access, and are rarely faster than arrays on modern hardware because of cache locality.',
      'BFS uses a queue and finds shortest paths in unweighted graphs. DFS uses a stack or recursion and suits exploring, cycle detection and topological sort.',
      'A trie stores strings by prefix and is good for autocomplete. A Bloom filter answers might contain or definitely does not, using little memory.',
      'Dijkstra finds shortest paths with non-negative weights using a priority queue.',
    ],
    usedWhen: [
      'Choosing storage inside a feature, solving algorithm problems, interviews.',
    ],
    qa: [
      { q: 'Array or linked list?', a: 'Use an array (or dynamic array) by default. It has O(1) indexing and great cache behavior. A linked list wins only when you often insert or remove at known positions without shifting.' },
      { q: 'When use a heap?', a: 'When you repeatedly need the smallest or largest item: schedulers, top-k problems, Dijkstra, merging sorted lists.' },
      { q: 'Adjacency list or matrix?', a: 'A list uses memory proportional to edges and suits sparse graphs. A matrix uses n squared memory but gives O(1) edge checks and suits dense graphs.' },
    ],
    pitfalls: [
      'Using a list for membership checks inside a loop, which turns O(n) into O(n squared). Use a set.',
      'Ignoring hash collisions and mutable keys.',
    ],
  },
  {
    id: 'recursion',
    name: 'Recursion and Dynamic Programming',
    area: 'Computer science basics',
    short: 'Base cases, the call stack, memoization and overlapping subproblems.',
    summary: 'Recursion solves a problem by solving smaller copies of it. Dynamic programming saves the answers to overlapping subproblems so each is computed once.',
    visuals: [
      { type: 'flow', cap: 'Recursive structure', steps: [
        { t: 'Base case', s: 'stop here' },
        { t: 'Smaller input', s: 'move toward the base case' },
        { t: 'Recursive call', s: 'trust it works' },
        { t: 'Combine', s: 'build this answer' },
      ] },
      { type: 'compare', cap: 'Fibonacci', left: { title: 'Naive recursion', items: ['fib(n) = fib(n-1) + fib(n-2)', 'Recomputes the same values', 'Exponential time'] }, right: { title: 'With memoization', items: ['Store each result by n', 'Each value computed once', 'Linear time, linear space'] } },
    ],
    ideas: [
      'Every recursive function needs a base case and progress toward it, or it recurses forever and overflows the stack.',
      'Memoization is top-down caching. Tabulation fills a table bottom-up. Both turn overlapping subproblems into polynomial time.',
      'Use DP when the problem has optimal substructure (the best answer is built from best sub-answers) and overlapping subproblems.',
      'Many recursions can be turned into loops with an explicit stack to avoid deep call stacks. Most JavaScript engines do not guarantee tail call optimization.',
    ],
    usedWhen: [
      'Trees, graphs, parsing, divide and conquer, backtracking, optimization problems.',
    ],
    qa: [
      { q: 'How do I recognize a DP problem?', a: 'You are asked for a best value or a count, choices at each step lead to smaller versions of the same problem, and a naive recursion repeats the same subproblems.' },
      { q: 'What causes a stack overflow?', a: 'Recursion that is too deep or has no reachable base case. Fix the base case, or rewrite with a loop or an explicit stack.' },
      { q: 'Memoization or tabulation?', a: 'Memoization is easier to write from the recurrence and computes only needed states. Tabulation avoids recursion depth limits and can reduce memory by keeping only the last row.' },
    ],
    pitfalls: [
      'Missing or wrong base case.',
      'Memoizing with mutable arguments as keys.',
    ],
  },
  {
    id: 'solid-design-patterns',
    name: 'SOLID and Design Patterns',
    area: 'Correctness',
    short: 'Principles for flexible code and a few patterns worth knowing.',
    summary: 'SOLID is a set of five guidelines for classes and modules that are easy to change. Design patterns are named solutions to recurring problems. Both are tools for managing change, not goals in themselves.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'SOLID', layers: [
        { t: 'S: Single Responsibility', s: 'one reason to change' },
        { t: 'O: Open/Closed', s: 'extend behavior without editing tested code' },
        { t: 'L: Liskov Substitution', s: 'subtypes must work wherever the base type is used' },
        { t: 'I: Interface Segregation', s: 'small, focused interfaces' },
        { t: 'D: Dependency Inversion', s: 'depend on abstractions, not concrete classes' },
      ] },
      { type: 'fan', cap: 'Strategy pattern: swap behavior behind one interface', top: { t: 'Checkout', s: 'calls pay(amount)' }, items: [
        { t: 'CardPayment', s: 'implements Payment' },
        { t: 'PayPalPayment', s: 'implements Payment' },
        { t: 'BankTransfer', s: 'implements Payment' },
      ] },
    ],
    ideas: [
      'Prefer composition over inheritance. Inheritance couples subclasses tightly to parents.',
      'Dependency injection passes dependencies in instead of creating them inside, which makes code testable.',
      'Useful patterns: Strategy (swap algorithms), Observer (notify subscribers), Factory (hide construction), Adapter (convert interfaces), Decorator (add behavior by wrapping), Repository (hide data access).',
      'YAGNI and KISS balance the urge to abstract: add flexibility when a second real use appears.',
    ],
    usedWhen: [
      'Code that changes often, and code that needs unit tests.',
    ],
    avoidWhen: [
      'Adding patterns to simple code that has one implementation and no reason to vary.',
    ],
    qa: [
      { q: 'What is the Liskov Substitution Principle?', a: 'Code written for a base type must keep working when given any subtype. A Square that breaks the behavior expected of a Rectangle violates it.' },
      { q: 'Why does dependency injection help testing?', a: 'You can pass a fake or stub in tests instead of the real database or network client, so tests are fast and isolated.' },
      { q: 'Inheritance or composition?', a: 'Use inheritance only for a true is-a relationship with shared behavior. Otherwise compose objects, which is more flexible and easier to change.' },
    ],
    pitfalls: [
      'Over-engineering with layers and interfaces nobody needs.',
      'Deep inheritance hierarchies.',
    ],
  },
  {
    id: 'event-sourcing-cqrs',
    name: 'Event Sourcing and CQRS',
    area: 'Architecture',
    short: 'Store changes as events, separate reads from writes.',
    summary: 'Event sourcing stores every change as an immutable event and rebuilds current state by replaying them. CQRS separates the model that handles commands (writes) from the model that serves queries (reads).',
    visuals: [
      { type: 'flow', cap: 'Event-sourced write and read side', steps: [
        { t: 'Command', s: 'PlaceOrder' },
        { t: 'Validate', s: 'against current state' },
        { t: 'Append event', s: 'OrderPlaced to the event store' },
        { t: 'Projection', s: 'updates a read model' },
        { t: 'Query', s: 'reads the read model' },
      ] },
      { type: 'compare', cap: 'State storage vs event storage', left: { title: 'Store current state', items: ['Row holds the latest value', 'History is lost unless added separately', 'Simple and familiar'] }, right: { title: 'Store events', items: ['Append-only log of what happened', 'Full audit trail, can rebuild or replay', 'Needs projections and event versioning'] } },
    ],
    ideas: [
      'Snapshots store periodic state so rebuilding does not replay the whole history.',
      'Read models are eventually consistent with the event log. The UI must tolerate a short delay.',
      'Events are facts in the past tense (OrderShipped) and are never edited. Fix mistakes with a new compensating event.',
      'Event schemas live for years, so plan versioning and upcasting from the start.',
    ],
    usedWhen: [
      'Strong audit needs, finance, complex domains where history matters, and systems that must replay or build new views later.',
    ],
    avoidWhen: [
      'Simple CRUD applications. The extra moving parts are rarely worth it.',
    ],
    qa: [
      { q: 'Can I use CQRS without event sourcing?', a: 'Yes. CQRS only separates read and write models, for example a normalized write database and a denormalized read store. Event sourcing is an independent choice.' },
      { q: 'How do I correct a wrong event?', a: 'Do not edit history. Append a compensating event that reverses or fixes the effect, and keep both for the audit trail.' },
      { q: 'What is the biggest cost of event sourcing?', a: 'Complexity: eventual consistency, projections, event versioning and difficulty querying raw events. It pays off only when you need what it gives.' },
    ],
    pitfalls: [
      'Using it everywhere by default.',
      'Events that expose internal implementation details.',
    ],
  },
  {
    id: 'consensus',
    name: 'Consensus: Raft and Paxos',
    area: 'Distributed systems',
    short: 'How replicas agree on one ordered log despite failures.',
    summary: 'Consensus lets a group of machines agree on a value or an ordered sequence of operations even if some fail. It underpins replicated databases, coordination services and leader election.',
    visuals: [
      { type: 'flow', cap: 'Raft in outline', steps: [
        { t: 'Election', s: 'a candidate gets votes from a majority' },
        { t: 'Leader', s: 'receives client writes' },
        { t: 'Replicate', s: 'sends log entries to followers' },
        { t: 'Commit', s: 'once a majority has stored the entry' },
        { t: 'Apply', s: 'state machine executes it' },
      ] },
      { type: 'bars', cap: 'Failures tolerated for a cluster of N nodes (majority quorum)', items: [
        { t: '3 nodes', w: 33, s: 'survives 1 failure, needs 2 up' },
        { t: '5 nodes', w: 66, s: 'survives 2 failures, needs 3 up' },
        { t: '7 nodes', w: 100, s: 'survives 3 failures, needs 4 up' },
      ] },
    ],
    ideas: [
      'A majority quorum guarantees any two quorums overlap, so a decision cannot be lost or contradicted. A cluster of 2f+1 nodes tolerates f failures.',
      'Raft was designed to be easier to understand than Paxos, with a strong leader, terms and log matching rules.',
      'Systems you may meet that rely on consensus: etcd, Consul, ZooKeeper and many distributed databases.',
      'Consensus needs a majority to be reachable. During a partition the minority side cannot make progress, which is the CP side of CAP.',
      'Consensus costs latency: each write waits for a majority round trip.',
    ],
    usedWhen: [
      'Leader election, distributed locks, configuration stores, replicated state machines.',
    ],
    avoidWhen: [
      'Data that does not need strong agreement. Simple replication with eventual consistency is cheaper.',
    ],
    qa: [
      { q: 'Why use an odd number of nodes?', a: 'A cluster of 4 tolerates the same single failure as 3 but needs a larger majority, so the extra node adds cost without adding fault tolerance.' },
      { q: 'What happens if the leader fails?', a: 'Followers stop hearing heartbeats, start an election after a randomized timeout, and a candidate with an up-to-date log that gets a majority of votes becomes the new leader.' },
      { q: 'Raft or Paxos?', a: 'They solve the same problem and are equivalent in power. Raft is usually preferred for new implementations because it is easier to understand and implement correctly.' },
    ],
    pitfalls: [
      'Running consensus clusters across high-latency regions without expecting slow writes.',
      'Writing your own consensus implementation instead of using a proven one.',
    ],
  },
  {
    id: 'design-docs',
    name: 'Design Docs and Technical Decisions',
    area: 'Leadership',
    short: 'Write down the problem, options, trade-offs and decision.',
    summary: 'A design doc is a short document written before building something large. It aligns people, exposes problems while they are cheap to fix, and records why a decision was made.',
    visuals: [
      { type: 'layers', dir: 'none', cap: 'A practical design doc outline', layers: [
        { t: 'Context and problem', s: 'what hurts today and for whom' },
        { t: 'Goals and non-goals', s: 'what success is, and what is out of scope' },
        { t: 'Proposal', s: 'architecture, data model, APIs, diagrams' },
        { t: 'Alternatives considered', s: 'and why they were rejected' },
        { t: 'Risks, rollout and testing', s: 'migration, monitoring, rollback' },
        { t: 'Open questions', s: 'what you still need input on' },
      ] },
    ],
    ideas: [
      'Non-goals prevent scope creep and make the real boundaries visible.',
      'Alternatives show you did not stop at the first idea, and help reviewers trust the choice.',
      'Architecture Decision Records (ADRs) capture one decision each: context, decision, consequences.',
      'Review asynchronously with comments first, then a meeting only for unresolved points.',
    ],
    usedWhen: [
      'Changes that are costly to reverse, cross several teams or take weeks of work.',
    ],
    avoidWhen: [
      'Small, easily reversible changes. A short description in the pull request is enough.',
    ],
    qa: [
      { q: 'How long should a design doc be?', a: 'As short as possible while answering the reviewers key questions, often two to six pages. Length is not a measure of quality.' },
      { q: 'Why record rejected options?', a: 'Months later people ask why you did not use X. The record saves repeated debates and shows the trade-offs considered.' },
      { q: 'Who should review?', a: 'People who will build it, people who run it, and those on affected teams, plus someone experienced who is not close to the project.' },
    ],
    pitfalls: [
      'Writing the doc after the code is done.',
      'Listing only one option.',
    ],
  },
  {
    id: 'tech-debt',
    name: 'Managing Technical Debt',
    area: 'Leadership',
    short: 'Decide what to pay down now, what to defer and how to track it.',
    summary: 'Technical debt is the future cost of shortcuts and outdated design choices in code. Like financial debt it accrues interest: the longer it stays, the more it slows every later change.',
    visuals: [
      { type: 'compare', cap: 'Two kinds of debt', left: { title: 'Deliberate', items: ['A conscious shortcut to ship sooner', 'Recorded and planned to be repaid', 'Can be a good trade-off'] }, right: { title: 'Accidental', items: ['Appears through unclear design or growth', 'Often unnoticed until it hurts', 'Needs detection through reviews and metrics'] } },
      { type: 'flow', cap: 'A simple prioritization loop', steps: [
        { t: 'List debt items', s: 'in the tracker' },
        { t: 'Estimate interest', s: 'how often it slows or breaks work' },
        { t: 'Estimate cost to fix', s: 'effort and risk' },
        { t: 'Pay the best ratio first', s: 'highest interest, lowest cost' },
      ] },
    ],
    ideas: [
      'Prioritize debt in code you change often. Debt in rarely touched code costs little.',
      'Refactor in small steps alongside feature work, protected by tests. Big rewrites are risky and often fail.',
      'Reserve a steady share of capacity for maintenance so debt does not pile up.',
      'Measure effects: lead time, defect rate, build times and onboarding time make the cost visible to non-engineers.',
    ],
    usedWhen: [
      'Planning roadmaps, and arguing for time to improve the codebase.',
    ],
    qa: [
      { q: 'Rewrite or refactor?', a: 'Refactor incrementally in almost all cases. A rewrite delays features, loses hidden knowledge in the old code and often reproduces the same problems. Consider it only when the platform is truly unmaintainable and you can migrate in slices.' },
      { q: 'How do I convince the business?', a: 'Translate to outcomes: slower delivery, more incidents, higher cost. Show data and propose a small, scoped investment with a measurable result.' },
      { q: 'What is the strangler fig approach?', a: 'Build new functionality beside the old system and route traffic to it piece by piece until the old parts can be removed.' },
    ],
    pitfalls: [
      'Calling every disliked piece of code debt.',
      'Cleaning up with no tests, which adds risk.',
    ],
  },
];