export const state = {
  tickets: [],
  reviewCount: 0,
  repos: [],
  accounts: [],
  deleted: new Set(),
  busy: false,
  view: 'new',
  selectedId: '',
  selectedStep: null,
  filter: 'all',
  query: '',
};