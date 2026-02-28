// offline-manager.js - Gestionnaire hors ligne
class OfflineManager {
  constructor() {
    this.db = null;
    this.isOnline = navigator.onLine;
    this.syncQueue = [];
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;
    
    console.log('📴 Initialisation du gestionnaire hors ligne');
    
    await this.initDatabase();
    this.setupListeners();
    this.loadQueue();
    
    if (this.isOnline) {
      this.syncData();
    }
    
    this.initialized = true;
    console.log('✅ Gestionnaire hors ligne initialisé');
  }

  async initDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('OfflineDB', 2);
      
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        
        // Students store
        if (!db.objectStoreNames.contains('students')) {
          db.createObjectStore('students', { keyPath: 'matricule' });
        }
        
        // Grades store
        if (!db.objectStoreNames.contains('grades')) {
          const store = db.createObjectStore('grades', { keyPath: 'id' });
          store.createIndex('studentId', 'studentId');
          store.createIndex('period', 'period');
        }
        
        // Homework store
        if (!db.objectStoreNames.contains('homework')) {
          const store = db.createObjectStore('homework', { keyPath: 'id' });
          store.createIndex('className', 'className');
        }
        
        // Sync queue
        if (!db.objectStoreNames.contains('sync_queue')) {
          db.createObjectStore('sync_queue', { keyPath: 'id', autoIncrement: true });
        }
        
        // Parent data
        if (!db.objectStoreNames.contains('parent')) {
          db.createObjectStore('parent', { keyPath: 'id' });
        }
        
        // Notifications
        if (!db.objectStoreNames.contains('notifications')) {
          const store = db.createObjectStore('notifications', { keyPath: 'id' });
          store.createIndex('timestamp', 'timestamp');
          store.createIndex('read', 'read');
        }
      };
      
      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };
      
      request.onerror = () => reject(request.error);
    });
  }

  setupListeners() {
    window.addEventListener('online', () => {
      console.log('📶 Connexion rétablie');
      this.isOnline = true;
      this.showNotification('📶 Connecté', 'La connexion est rétablie. Synchronisation en cours...', 'success');
      this.syncData();
    });
    
    window.addEventListener('offline', () => {
      console.log('📴 Connexion perdue');
      this.isOnline = false;
      this.showNotification('📴 Hors ligne', 'Vous êtes en mode hors ligne. Les données seront synchronisées automatiquement à la reconnexion.', 'warning');
    });
  }

  async saveData(storeName, data) {
    if (!this.db) await this.initDatabase();
    
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([storeName], 'readwrite');
      const store = tx.objectStore(storeName);
      
      const request = store.put(data);
      
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getData(storeName, key) {
    if (!this.db) await this.initDatabase();
    
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([storeName], 'readonly');
      const store = tx.objectStore(storeName);
      
      const request = store.get(key);
      
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getAllData(storeName) {
    if (!this.db) await this.initDatabase();
    
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([storeName], 'readonly');
      const store = tx.objectStore(storeName);
      
      const request = store.getAll();
      
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async queueForSync(data) {
    if (!this.db) await this.initDatabase();
    
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['sync_queue'], 'readwrite');
      const store = tx.objectStore('sync_queue');
      
      const request = store.add({
        ...data,
        timestamp: Date.now(),
        status: 'pending'
      });
      
      request.onsuccess = () => {
        this.loadQueue();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async loadQueue() {
    if (!this.db) await this.initDatabase();
    
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['sync_queue'], 'readonly');
      const store = tx.objectStore('sync_queue');
      
      const request = store.getAll();
      
      request.onsuccess = () => {
        this.syncQueue = request.result;
        resolve(this.syncQueue);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async syncData() {
    if (!this.isOnline) return;
    
    await this.loadQueue();
    
    if (this.syncQueue.length === 0) {
      console.log('✅ Rien à synchroniser');
      return;
    }
    
    console.log(`🔄 Synchronisation de ${this.syncQueue.length} élément(s)...`);
    
    for (const item of this.syncQueue) {
      try {
        // Traiter selon le type
        switch (item.type) {
          case 'grade':
            await this.syncGrade(item);
            break;
          case 'homework':
            await this.syncHomework(item);
            break;
          case 'attendance':
            await this.syncAttendance(item);
            break;
          default:
            console.warn('Type inconnu:', item.type);
        }
        
        // Supprimer de la queue
        await this.removeFromQueue(item.id);
        
      } catch (error) {
        console.error('❌ Erreur synchronisation:', error);
        
        // Mettre à jour le statut
        const tx = this.db.transaction(['sync_queue'], 'readwrite');
        const store = tx.objectStore('sync_queue');
        await store.put({
          ...item,
          status: 'error',
          error: error.message,
          retryCount: (item.retryCount || 0) + 1
        });
      }
    }
    
    console.log('✅ Synchronisation terminée');
    
    // Notifier le Service Worker
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'SYNC_COMPLETE'
      });
    }
  }

  async removeFromQueue(id) {
    const tx = this.db.transaction(['sync_queue'], 'readwrite');
    const store = tx.objectStore('sync_queue');
    await store.delete(id);
  }

  async syncGrade(item) {
    // Implémenter selon votre API
    console.log('Synchronisation note:', item);
    // await fetch('/api/grades', { method: 'POST', body: JSON.stringify(item.data) });
  }

  async syncHomework(item) {
    console.log('Synchronisation devoir:', item);
  }

  async syncAttendance(item) {
    console.log('Synchronisation présence:', item);
  }

  showNotification(title, message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `notification-toast ${type}`;
    toast.innerHTML = `
      <div class="notification-header">
        <div class="notification-title">${title}</div>
        <button class="notification-close">&times;</button>
      </div>
      <div class="notification-body">${message}</div>
    `;
    
    document.body.appendChild(toast);
    
    setTimeout(() => toast.classList.add('show'), 100);
    
    toast.querySelector('.notification-close').addEventListener('click', () => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    });
    
    setTimeout(() => {
      if (toast.parentNode) {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
      }
    }, 5000);
  }

  async saveParentData(parent, children) {
    await this.saveData('parent', {
      id: 'current',
      parent: parent,
      children: children,
      updatedAt: Date.now()
    });
  }
}

// Instance unique
window.offlineManager = new OfflineManager();