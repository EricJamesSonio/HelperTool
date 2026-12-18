import { WEB_TOPICS } from './studyTopicsWeb.js';
import { SYSTEMS_TOPICS } from './studyTopicsSystems.js';
import { ML_TOPICS } from './studyTopicsML.js';
import { WEB2_TOPICS } from './studyTopicsWeb2.js';
import { SE2_TOPICS } from './studyTopicsSE2.js';
import { ML2_TOPICS } from './studyTopicsML2.js';
import { WEB3_TOPICS } from './studyTopicsWeb3.js';
import { LEAD_TOPICS } from './studyTopicsLead.js';
import { ML3_TOPICS } from './studyTopicsML3.js';

const _map = {};
for (const t of [].concat(WEB_TOPICS, SYSTEMS_TOPICS, ML_TOPICS, WEB2_TOPICS, SE2_TOPICS, ML2_TOPICS, WEB3_TOPICS, LEAD_TOPICS, ML3_TOPICS)) {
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
          { name: 'Web foundations', topics: ['http-basics', 'html-css-layout', 'js-event-loop', 'typescript-types'] },
          { name: 'APIs and data', topics: ['rest-apis', 'json-forms', 'sql-basics'] },
          { name: 'Quality', topics: ['testing-pyramid', 'devtools'] },
          { name: 'Tooling', topics: ['git-workflow', 'npm-packages'] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Owns features end to end: auth, data, performance and security.',
        groups: [
          { name: 'Frontend architecture', topics: ['rendering-strategies', 'state-management', 'web-performance'] },
          { name: 'Backend and data', topics: ['auth-sessions-jwt', 'db-indexing', 'sql-transactions', 'caching'] },
          { name: 'Real-time', topics: ['websockets-realtime'] },
          { name: 'Security', topics: ['web-security'] },
          { name: 'Delivery', topics: ['cicd', 'docker-basics'] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Designs systems that scale, stay up and can be understood by a team.',
        groups: [
          { name: 'Scaling', topics: ['database-sharding', 'load-balancing', 'caching', 'message-queues', 'cdn-edge'] },
          { name: 'Architecture', topics: ['monolith-vs-microservices', 'rate-limiting', 'resilience-patterns'] },
          { name: 'Reliability', topics: ['observability', 'incident-response'] },
          { name: 'Leadership', topics: ['design-docs', 'tech-debt'] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Sets technical direction across teams.',
        groups: [
          { name: 'Direction', topics: ['platform-strategy', 'cross-team-leadership', 'cost-capacity'] },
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
          { name: 'Computer science basics', topics: ['big-o', 'data-structures', 'recursion'] },
          { name: 'Working with others', topics: ['testing-pyramid', 'git-workflow'] },
          { name: 'Systems basics', topics: ['http-basics', 'sql-basics'] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Builds services that are correct under load and concurrency.',
        groups: [
          { name: 'Data', topics: ['db-indexing', 'sql-transactions', 'caching', 'message-queues'] },
          { name: 'Correctness', topics: ['concurrency', 'solid-design-patterns'] },
          { name: 'APIs and security', topics: ['rest-apis', 'auth-sessions-jwt', 'web-security'] },
          { name: 'Delivery', topics: ['cicd', 'docker-basics'] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Designs distributed systems and reasons about failure.',
        groups: [
          { name: 'Distributed systems', topics: ['database-sharding', 'cap-theorem', 'consensus', 'load-balancing', 'message-queues'] },
          { name: 'Architecture', topics: ['monolith-vs-microservices', 'event-sourcing-cqrs', 'resilience-patterns', 'rate-limiting'] },
          { name: 'Operations', topics: ['observability', 'incident-response'] },
          { name: 'Leadership', topics: ['design-docs', 'tech-debt'] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Shapes architecture and engineering practice across an organization.',
        groups: [
          { name: 'Direction', topics: ['architecture-governance', 'build-vs-buy', 'platform-strategy', 'cross-team-leadership', 'cost-capacity'] },
          { name: 'People', topics: ['mentoring'] },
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
          { name: 'Math foundations', topics: ['linear-algebra', 'probability-stats'] },
          { name: 'Core ML', topics: ['overfitting-bias-variance', 'train-eval-metrics', 'gradient-descent'] },
          { name: 'Classic models and data', topics: ['linear-logistic-regression', 'tree-ensembles', 'data-cleaning-eda'] },
          { name: 'Tools', topics: ['python-numpy-pandas'] },
        ],
      },
      {
        id: 'mid',
        name: 'Mid-level',
        blurb: 'Deep learning and modern architectures.',
        groups: [
          { name: 'Deep learning', topics: ['neural-networks-backprop', 'cnn', 'transformers-attention'] },
          { name: 'Practice', topics: ['feature-engineering', 'hyperparameter-tuning', 'embeddings-vector-search', 'pytorch'] },
        ],
      },
      {
        id: 'senior',
        name: 'Senior',
        blurb: 'Ships and operates ML and LLM systems at scale.',
        groups: [
          { name: 'LLM systems', topics: ['rag', 'lora-finetuning', 'llm-evaluation'] },
          { name: 'Production', topics: ['mlops-deployment', 'distributed-training', 'inference-optimization'] },
          { name: 'Responsibility', topics: ['responsible-ai'] },
        ],
      },
      {
        id: 'staff',
        name: 'Staff / Lead',
        blurb: 'Defines ML strategy and platform direction.',
        groups: [
          { name: 'Direction', topics: ['ml-platform-strategy', 'research-to-production', 'measuring-ml-impact'] },
        ],
      },
    ],
  },
];