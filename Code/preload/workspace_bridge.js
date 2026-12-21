const { ipcRenderer } = require('electron');

module.exports = {
    workspaceGetAll:        ()      => ipcRenderer.invoke('workspaceGetAll'),
    workspaceSaveAll:       (data)  => ipcRenderer.invoke('workspaceSaveAll', data),
    workspaceExportBackup:  ()      => ipcRenderer.invoke('workspaceExportBackup'),
    workspaceImportBackup:  ()      => ipcRenderer.invoke('workspaceImportBackup'),
};