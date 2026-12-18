import { WEB_TOPICS } from './studyTopicsWeb.js';
import { SYSTEMS_TOPICS } from './studyTopicsSystems.js';
import { ML_TOPICS } from './studyTopicsML.js';

const _map = {};
for (const t of [].concat(WEB_TOPICS, SYSTEMS_TOPICS, ML_TOPICS)) {
  _map[t.id] = t;
}

export function getTopic(id) {
  return _map[id] || null;
}

export const ROLES = [
  {
    id: 'web-developer',
    name: 'Web Developer',
    blurb: 'Builds websites and web apps across browser, server and database.',
    levels: [
      {
        id: 'junior',
        name: 'Junior',
        blurb: 'Core web platform skills and the habits that keep code working.',
        groups: [
          { name: 'Web foundations', topics: ['http-basics', 'html-css-layout', 'js-event-loop'] },
          { name: 'APIs and data', topics: ['rest-apis', { n: 'JSON and forms', d: 'Send, validate and display structured data safely.' }] },
          { name: 'Quality', topics: ['testing-pyramid', { n: 'Browser DevTools', d: 'Network, Elements, Console and Performance panels.' }] },
          { name: 'Tooling', topics: [{ n: 'Git branching and pull requests', d: 'Branch, commit, review and merge without breaking main.' }, { n: 'npm and package management', d: 'Dependencies, lockfiles and semantic versioning.' }] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Owns features end to end: auth, data, performance and security.',
        groups: [
          { name: 'Frontend architecture', topics: ['rendering-strategies', { n: 'State management', d: 'Local vs shared vs server state, and where each belongs.' }, { n: 'Web performance', d: 'Core Web Vitals: LCP, INP and CLS, plus bundle size and image strategy.' }] },
          { name: 'Backend and data', topics: ['auth-sessions-jwt', 'db-indexing', 'caching'] },
          { name: 'Security', topics: ['web-security'] },
          { name: 'Delivery', topics: [{ n: 'CI/CD pipelines', d: 'Automated build, test and deploy on every change.' }, { n: 'Docker basics', d: 'Images, containers and reproducible environments.' }] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Designs systems that scale, stay up and can be understood by a team.',
        groups: [
          { name: 'Scaling', topics: ['database-sharding', 'load-balancing', 'caching', 'message-queues'] },
          { name: 'Architecture', topics: ['monolith-vs-microservices', { n: 'CDN and edge delivery', d: 'Serve static and cacheable content close to users.' }, { n: 'Rate limiting', d: 'Protect services with token bucket or sliding window limits.' }] },
          { name: 'Reliability', topics: ['observability', { n: 'Incident response', d: 'Triage, mitigate, communicate and write blameless postmortems.' }] },
          { name: 'Leadership', topics: [{ n: 'Design docs and technical decisions', d: 'Write down options, trade-offs and the decision.' }, { n: 'Managing technical debt', d: 'Decide what to pay down now and what to defer.' }] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Sets technical direction across teams.',
        groups: [
          { name: 'Direction', topics: [{ n: 'Platform and architecture strategy', d: 'Choose shared foundations that many teams can build on.' }, { n: 'Cross-team technical leadership', d: 'Align teams without direct authority.' }, { n: 'Cost and capacity planning', d: 'Forecast load and spend, and design for both.' }] },
        ],
      },
    ],
  },
  {
    id: 'software-engineer',
    name: 'Software Engineer',
    blurb: 'Designs and builds reliable software, from algorithms to distributed systems.',
    levels: [
      {
        id: 'junior',
        name: 'Junior',
        blurb: 'Fundamentals that every later skill builds on.',
        groups: [
          { name: 'Computer science basics', topics: ['big-o', { n: 'Core data structures', d: 'Arrays, hash maps, stacks, queues, trees and graphs.' }, { n: 'Recursion', d: 'Base case, recursive case and call stack depth.' }] },
          { name: 'Working with others', topics: ['testing-pyramid', { n: 'Git and code review', d: 'Small commits, clear messages and useful review comments.' }] },
          { name: 'Systems basics', topics: ['http-basics', { n: 'SQL basics', d: 'SELECT, JOIN, GROUP BY and transactions.' }] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Builds services that are correct under load and concurrency.',
        groups: [
          { name: 'Data', topics: ['db-indexing', 'caching', 'message-queues'] },
          { name: 'Correctness', topics: ['concurrency', { n: 'Design patterns', d: 'Strategy, observer, factory and when not to use them.' }] },
          { name: 'APIs and security', topics: ['rest-apis', 'auth-sessions-jwt', 'web-security'] },
          { name: 'Delivery', topics: [{ n: 'CI/CD pipelines', d: 'Automated build, test and deploy on every change.' }] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Designs distributed systems and reasons about failure.',
        groups: [
          { name: 'Distributed systems', topics: ['database-sharding', 'cap-theorem', 'load-balancing', 'message-queues'] },
          { name: 'Architecture', topics: ['monolith-vs-microservices', { n: 'Event sourcing and CQRS', d: 'Store events as the source of truth and separate reads from writes.' }, { n: 'Consensus (Raft, Paxos)', d: 'How replicas agree on a single ordered log.' }] },
          { name: 'Operations', topics: ['observability', { n: 'Rate limiting', d: 'Protect services with token bucket or sliding window limits.' }] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Shapes architecture and engineering practice across an organization.',
        groups: [
          { name: 'Direction', topics: [{ n: 'Architecture governance', d: 'Lightweight review, decision records and shared standards.' }, { n: 'Build vs buy', d: 'Total cost, risk and strategic fit.' }, { n: 'Mentoring and growing engineers', d: 'Multiply the output of the whole team.' }] },
        ],
      },
    ],
  },
  {
    id: 'machine-learning',
    name: 'Machine Learning',
    blurb: 'Trains, evaluates and ships models, from classic ML to large language models.',
    levels: [
      {
        id: 'junior',
        name: 'Junior',
        blurb: 'The core loop: data, model, loss, evaluation.',
        groups: [
          { name: 'Core ML', topics: ['overfitting-bias-variance', 'train-eval-metrics', 'gradient-descent'] },
          { name: 'Math and tools', topics: [{ n: 'Python, NumPy and pandas', d: 'Vectorized computation and tabular data handling.' }, { n: 'Probability and statistics', d: 'Distributions, expectation, variance and hypothesis testing.' }, { n: 'Linear algebra', d: 'Vectors, matrices, dot products and matrix multiplication.' }] },
          { name: 'Classic models', topics: [{ n: 'Linear and logistic regression', d: 'The baseline models you should always try first.' }, { n: 'Data cleaning and EDA', d: 'Missing values, outliers and understanding the data before modeling.' }] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Deep learning and modern architectures.',
        groups: [
          { name: 'Deep learning', topics: ['neural-networks-backprop', 'transformers-attention', { n: 'Convolutional networks', d: 'Local filters and weight sharing for images.' }] },
          { name: 'Practice', topics: [{ n: 'Feature engineering', d: 'Turn raw data into signals a model can use.' }, { n: 'Hyperparameter tuning', d: 'Grid, random and Bayesian search with proper validation.' }, { n: 'PyTorch', d: 'Tensors, autograd, datasets and training loops.' }] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Ships and operates ML and LLM systems at scale.',
        groups: [
          { name: 'LLM systems', topics: ['rag', { n: 'Fine-tuning (LoRA)', d: 'Adapt a pretrained model by training small low-rank adapters.' }, { n: 'LLM evaluation', d: 'Task sets, rubric grading and regression tests for prompts and models.' }] },
          { name: 'Production', topics: ['mlops-deployment', 'distributed-training', { n: 'Inference optimization', d: 'Batching, quantization, caching and KV cache management.' }] },
          { name: 'Responsibility', topics: [{ n: 'Responsible AI', d: 'Bias testing, privacy, safety evaluation and documentation.' }] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Defines ML strategy and platform direction.',
        groups: [
          { name: 'Direction', topics: [{ n: 'ML platform strategy', d: 'Shared feature, training and serving infrastructure.' }, { n: 'Research to production', d: 'Decide which ideas are worth productizing and how to de-risk them.' }, { n: 'Measuring ML impact', d: 'Tie offline metrics to online business outcomes.' }] },
        ],
      },
    ],
  },
];