export const state = {
  tickets: [],
  reviewCount: 0,
  repos: [],
  accounts: [],
  deleted: new Set(),
  busy: false,
  view: 'tickets',
  selectedId: '',
  selectedStep: null,
  filter: 'all',
  query: '',
};