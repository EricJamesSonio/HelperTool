export const SYSTEMS_TOPICS = [
  {
    id: 'database-sharding',
    name: 'Database Sharding',
    area: 'Scaling data',
    short: 'Splitting one large database across many nodes by a shard key.',
    summary: 'Sharding splits a dataset horizontally: each shard is a separate database node that holds a subset of the rows. A router sends each request to the shard that owns the data. It scales storage and write throughput beyond what one machine can handle.',
    visuals: [
      { type: 'fan', cap: 'Hash-based sharding by user_id', top: { t: 'App + shard router', s: 'shard = hash(user_id) mod N' }, items: [
        { t: 'Shard A', s: 'users hashing to 0' },
        { t: 'Shard B', s: 'users hashing to 1' },
        { t: 'Shard C', s: 'users hashing to 2' },
      ] },
      { type: 'layers', cap: 'Scaling ladder: climb in this order, shard last', layers: [
        { t: '1. Fix queries and add indexes', s: 'cheapest win' },
        { t: '2. Add a cache', s: 'offload repeated reads' },
        { t: '3. Read replicas', s: 'scale reads, add failover' },
        { t: '4. Scale up the primary', s: 'bigger machine' },
        { t: '5. Partition large tables', s: 'same server, smaller pieces' },
        { t: '6. Shard across servers', s: 'scale writes and storage' },
      ] },
      { type: 'compare', cap: 'Replication vs sharding', left: { title: 'Replication', items: ['Same data copied to several nodes', 'Scales reads and gives high availability', 'Does not increase write capacity'] }, right: { title: 'Sharding', items: ['Different data on each node', 'Scales writes and total storage', 'Adds query and operational complexity'] } },
    ],
    ideas: [
      'The shard key decides where a row lives. It should have high cardinality, spread data evenly and match your most common query.',
      'Strategies: hash (even spread), range (good for range scans but can create hot shards), directory or lookup table (flexible, extra hop), geographic.',
      'Consistent hashing lets you add or remove a node while moving only a fraction of the keys, instead of reshuffling almost everything as plain modulo does.',
      'Queries that span shards, joins across shards and multi-shard transactions become expensive or need extra patterns such as sagas.',
      'Resharding (changing the layout later) is one of the hardest operations, so plan capacity and key choice early.',
    ],
    usedWhen: [
      'A single primary can no longer keep up with write throughput even after indexing, caching, replicas and vertical scaling.',
      'The dataset no longer fits comfortably on one machine, or backups and maintenance take too long.',
      'Data has a natural partition key, such as tenant or user, and most queries touch one key.',
    ],
    avoidWhen: [
      'You have not yet exhausted indexing, caching, read replicas, query tuning and a bigger instance.',
      'Your workload is read-heavy. Replicas are far simpler.',
      'You need frequent cross-entity joins and transactions with no natural partition key.',
    ],
    qa: [
      { q: 'When to do database sharding?', a: 'When one primary can no longer handle the write load or data volume after the cheaper steps: query tuning and indexes, caching, read replicas, a larger machine and table partitioning. Typical signals are saturated write throughput, storage or connection limits, and maintenance windows (backups, schema changes) that are too long. There is no universal row-count threshold, so decide with measurements.' },
      { q: 'How do I choose a shard key?', a: 'Pick a key with high cardinality that spreads load evenly, appears in most queries so they hit one shard, and rarely changes. Examples are tenant_id or user_id. Avoid monotonically increasing keys with range sharding, which send all new writes to the last shard.' },
      { q: 'Hash or range sharding?', a: 'Hash sharding balances data and load well but scatters range queries across all shards. Range sharding keeps neighboring keys together for efficient scans but risks hotspots when traffic concentrates on a range.' },
      { q: 'What do I give up when I shard?', a: 'Easy joins across shards, global unique constraints, simple multi-row transactions and simple operations. Cross-shard work needs application logic, scatter-gather queries or patterns such as sagas.' },
      { q: 'Are there alternatives to hand-rolled sharding?', a: 'Yes. Middleware such as Vitess (MySQL) or Citus (PostgreSQL), distributed SQL databases such as CockroachDB or Google Spanner, and databases with built-in partitioning such as Cassandra, DynamoDB or MongoDB sharding.' },
      { q: 'What is a hot shard?', a: 'A shard that receives disproportionate traffic, for example one very large tenant or a celebrity user. Fix it with a better key, splitting the hot key range, or giving large tenants their own shard.' },
    ],
    pitfalls: [
      'Sharding too early, paying the complexity before it is needed.',
      'A skewed shard key that leaves one shard overloaded.',
      'Using mod N hashing so that adding a node moves nearly all data.',
      'Forgetting a plan for backups, schema migrations and resharding.',
    ],
  },
  {
    id: 'monolith-vs-microservices',
    name: 'Monolith vs Microservices',
    area: 'Architecture',
    short: 'Trade-offs between one deployable unit and many small services.',
    summary: 'A monolith deploys the whole application as one unit. Microservices split it into independently deployable services around business capabilities. The split buys team autonomy and targeted scaling, and costs you network failures, distributed data and operational overhead.',
    visuals: [
      { type: 'compare', cap: 'Same product, two shapes', left: { title: 'Monolith', items: ['One codebase, one deploy', 'In-process calls, simple transactions', 'Easy to start and debug', 'Whole app scales and releases together'] }, right: { title: 'Microservices', items: ['Many services, each with its own data', 'Network calls, eventual consistency', 'Independent deploy and scaling per service', 'Needs strong automation and observability'] } },
      { type: 'fan', cap: 'Typical microservice request path', top: { t: 'API gateway', s: 'auth, routing, rate limits' }, items: [
        { t: 'Orders service', s: 'own database' },
        { t: 'Payments service', s: 'own database' },
        { t: 'Catalog service', s: 'own database' },
      ] },
    ],
    ideas: [
      'A modular monolith keeps strict module boundaries inside one deployable. It gives most of the design benefits with far less operational cost.',
      'Split along bounded contexts (business domains), not technical layers.',
      'Each service owns its data. Sharing one database couples services tightly.',
      'Across services use sagas with compensating actions and the outbox pattern instead of distributed transactions.',
      'Conway law: system structure tends to mirror the communication structure of the teams building it.',
    ],
    usedWhen: [
      'Many teams need to deploy independently without coordinating releases.',
      'Parts of the system have very different scaling, reliability or technology needs.',
      'Domain boundaries are already clear and stable.',
    ],
    avoidWhen: [
      'A small team or an early product where the domain is still changing.',
      'You lack automated deployment, monitoring and on-call practices.',
    ],
    qa: [
      { q: 'When should I split a monolith?', a: 'When team size or release conflicts slow you down, when a component needs very different scaling, and when you can draw clean domain boundaries. Start by modularizing inside the monolith, then extract the services that earn it.' },
      { q: 'What is a distributed monolith?', a: 'A system split into services that are so tightly coupled they must be deployed together or fail together. It has the costs of microservices and none of the benefits.' },
      { q: 'How do transactions work across services?', a: 'Use a saga: a sequence of local transactions where each step has a compensating action to undo it on failure, often coordinated with events and the transactional outbox pattern.' },
    ],
    pitfalls: [
      'Splitting too early and too finely (nano-services).',
      'Shared database between services.',
      'Synchronous call chains that make availability the product of every service.',
    ],
  },
  {
    id: 'observability',
    name: 'Observability: Logs, Metrics, Traces',
    area: 'Reliability',
    short: 'Understanding a running system and defining SLOs.',
    summary: 'Observability is the ability to understand what a system is doing from the signals it emits. The three main signals are logs, metrics and traces, used together to detect, locate and explain problems.',
    visuals: [
      { type: 'fan', cap: 'Three pillars of telemetry', top: { t: 'Your service', s: 'emits telemetry' }, items: [
        { t: 'Logs', s: 'discrete events with detail' },
        { t: 'Metrics', s: 'numbers over time, cheap to aggregate' },
        { t: 'Traces', s: 'one request across many services' },
      ] },
      { type: 'flow', cap: 'From signal to action', steps: [
        { t: 'SLI', s: 'measure, for example request success rate' },
        { t: 'SLO', s: 'target, for example 99.9 percent' },
        { t: 'Error budget', s: 'allowed failures left' },
        { t: 'Alert', s: 'page when budget burns fast' },
      ] },
    ],
    ideas: [
      'Use structured logs (key-value or JSON) with a request or trace ID so entries can be correlated.',
      'RED method for services: Rate, Errors, Duration. USE method for resources: Utilization, Saturation, Errors.',
      'Distributed tracing propagates a trace ID through every call so you can see where time was spent.',
      'OpenTelemetry is a vendor-neutral standard for producing traces, metrics and logs.',
      'An SLO is an internal target for an SLI. The error budget is the gap between 100 percent and the SLO, and it guides how risky releases can be.',
    ],
    usedWhen: [
      'Any production system, from the first deployment.',
      'Debugging latency or failures across several services.',
    ],
    qa: [
      { q: 'What is the difference between monitoring and observability?', a: 'Monitoring checks known failure modes with dashboards and alerts. Observability gives you rich enough data to investigate failures you did not predict by asking new questions of the telemetry.' },
      { q: 'What should I alert on?', a: 'Symptoms users feel, such as error rate and latency against an SLO, rather than every cause like high CPU. Each page should be urgent and actionable.' },
      { q: 'Why add trace IDs to logs?', a: 'They let you jump from one slow trace to every log line produced by that request across all services.' },
    ],
    pitfalls: [
      'Metrics with unbounded label values (for example user ID), which explode cost.',
      'Logging secrets or personal data.',
      'Alert fatigue from noisy, non-actionable alerts.',
    ],
  },
  {
    id: 'load-balancing',
    name: 'Load Balancing',
    area: 'Scaling',
    short: 'Distributing traffic across servers with health checks.',
    summary: 'A load balancer spreads incoming requests across several servers so no one server is overwhelmed and failures are hidden from users. It also performs health checks to stop sending traffic to unhealthy instances.',
    visuals: [
      { type: 'fan', cap: 'Requests spread across healthy instances', top: { t: 'Load balancer', s: 'health checks and routing' }, items: [
        { t: 'Server 1', s: 'healthy' },
        { t: 'Server 2', s: 'healthy' },
        { t: 'Server 3', s: 'removed after failed checks' },
      ] },
      { type: 'compare', cap: 'Layer 4 vs Layer 7', left: { title: 'L4 (transport)', items: ['Routes by IP and port', 'Very fast, protocol agnostic', 'Cannot read HTTP details'] }, right: { title: 'L7 (application)', items: ['Routes by path, host, header or cookie', 'Can terminate TLS and rewrite requests', 'More processing per request'] } },
    ],
    ideas: [
      'Common algorithms: round robin, weighted round robin, least connections, and consistent or IP hashing for affinity.',
      'Stateless servers are easy to balance. If state must stay on one server, use sticky sessions or move the state to a shared store.',
      'The load balancer can itself be a single point of failure, so run it redundantly or use a managed service.',
      'Global load balancing routes users to the nearest or healthiest region, often using DNS.',
    ],
    usedWhen: [
      'More than one application instance serves the same traffic.',
      'You want zero-downtime deploys and automatic removal of failing instances.',
    ],
    qa: [
      { q: 'L4 or L7?', a: 'Use L4 for raw speed and non-HTTP protocols. Use L7 when you need path or host based routing, TLS termination, header handling or per-request features.' },
      { q: 'Are sticky sessions a good idea?', a: 'They are a workaround that ties a user to one server, which uneven load and makes failover lose that session. Prefer stateless servers with session data in a shared store.' },
      { q: 'What happens if the load balancer fails?', a: 'Run at least two in active-passive or active-active mode behind a shared address or DNS, or use a managed load balancer that is redundant for you.' },
    ],
    pitfalls: [
      'Health checks that only test the port, not the real dependency path.',
      'Long-lived connections that pin traffic and unbalance servers.',
    ],
  },
  {
    id: 'cap-theorem',
    name: 'CAP Theorem and Consistency',
    area: 'Distributed systems',
    short: 'Consistency vs availability when the network partitions.',
    summary: 'The CAP theorem says that when a network partition happens, a distributed data store must choose between consistency (every read sees the latest write) and availability (every request gets a response). Partitions are a fact of life, so the real choice is what to give up during one.',
    visuals: [
      { type: 'compare', cap: 'What a system does during a partition', left: { title: 'CP: favor consistency', items: ['Refuses or delays requests it cannot answer correctly', 'Reads see the latest committed write', 'Examples of style: coordination services, strongly consistent stores'] }, right: { title: 'AP: favor availability', items: ['Keeps answering, maybe with stale data', 'Replicas reconcile later (eventual consistency)', 'Examples of style: Dynamo-style stores, Cassandra with low consistency levels'] } },
      { type: 'flow', cap: 'Quorum reads and writes with N replicas', steps: [
        { t: 'Write to W replicas', s: 'acknowledged' },
        { t: 'Read from R replicas', s: 'newest version wins' },
        { t: 'R + W > N', s: 'sets overlap, read sees latest write' },
      ] },
    ],
    ideas: [
      'CAP is often misquoted as pick two of three. In practice you cannot opt out of partitions, so the tradeoff appears only when one occurs.',
      'PACELC extends it: if there is a Partition choose Availability or Consistency, Else choose Latency or Consistency. Even without failures, stronger consistency costs latency.',
      'Consistency is a spectrum: linearizable (strongest), sequential, causal, read-your-writes, eventual.',
      'Choose per use case: payments and inventory need strong consistency, feeds and counters often tolerate eventual consistency.',
    ],
    usedWhen: [
      'Choosing or configuring a replicated database.',
      'Designing multi-region systems.',
      'Deciding how a feature should behave when a dependency is unreachable.',
    ],
    qa: [
      { q: 'Do I really choose two of three?', a: 'Not quite. A distributed system must tolerate partitions, so the decision is between consistency and availability while a partition lasts. When the network is healthy you can have both.' },
      { q: 'What is eventual consistency?', a: 'If no new writes occur, all replicas will converge to the same value after some time. Until then, reads may return older data.' },
      { q: 'Does R + W > N guarantee the latest value?', a: 'It makes read and write replica sets overlap so a read contacts at least one replica with the latest acknowledged write. It does not cover every edge case such as concurrent writes or clock problems, so version resolution is still needed.' },
    ],
    pitfalls: [
      'Assuming a database is strongly consistent without checking its defaults.',
      'Ignoring how the app behaves when a replica returns stale data.',
    ],
  },
];