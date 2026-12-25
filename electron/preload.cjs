const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (filePath, content) => ipcRenderer.invoke('file:save', { filePath, content }),
  loadAnno: (filePath) => ipcRenderer.invoke('anno:load', filePath),
  saveAnno: (filePath, data) => ipcRenderer.invoke('anno:save', { filePath, data }),
  setTitle: (title) => ipcRenderer.invoke('window:title', title),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  listBooks: () => ipcRenderer.invoke('books:list'),
  saveBook: (book) => ipcRenderer.invoke('books:save', book),
  loadBook: (id) => ipcRenderer.invoke('books:load', id),
  removeBook: (id) => ipcRenderer.invoke('books:remove', id),
  pickPdf: () => ipcRenderer.invoke('import:pick'),
  runImport: (payload) => ipcRenderer.invoke('import:run', payload),
  pickAnswerPdf: () => ipcRenderer.invoke('answers:pick'),
  importAnswers: (payload) => ipcRenderer.invoke('answers:import', payload),
  loadAnswers: (bookId) => ipcRenderer.invoke('answers:load', bookId),
  setAnswer: (payload) => ipcRenderer.invoke('answers:set', payload),
  loadGrades: (bookId) => ipcRenderer.invoke('grades:load', bookId),
  addGrade: (payload) => ipcRenderer.invoke('grades:add', payload),
  gradeRun: (payload) => ipcRenderer.invoke('grade:run', payload),
  onImportProgress: (cb) => {
    const h = (_e, p) => cb(p)
    ipcRenderer.on('import:progress', h)
    return () => ipcRenderer.off('import:progress', h)
  },
  onAutoImport: (cb) => {
    const h = (_e, p) => cb(p)
    ipcRenderer.on('import:auto', h)
    return () => ipcRenderer.off('import:auto', h)
  },
  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winToggleMax: () => ipcRenderer.invoke('win:toggle-max'),
  winClose: () => ipcRenderer.invoke('win:close'),
  winIsMax: () => ipcRenderer.invoke('win:is-max'),
  copyText: (text) => ipcRenderer.invoke('clip:write', text),
  platform: process.platform,
})
