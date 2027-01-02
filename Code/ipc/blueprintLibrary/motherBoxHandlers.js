const { ipcMain } = require('electron');
const store = require('./motherBoxStore.js');

function register() {
  ipcMain.handle('motherbox:get', () => store.load());
  ipcMain.handle('motherbox:saveItem', (event, payload) => store.saveItem(payload));
  ipcMain.handle('motherbox:deleteItem', (event, payload) => store.deleteItem(payload));
}

module.exports = { register };