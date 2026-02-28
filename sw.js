// sw.js - Service Worker UNIFIÉ - Version 5.2 avec badges et offline
const CACHE_NAME = 'cs-lacolombe-v5.2';
const APP_VERSION = '5.2.0';
let badgeCount = 0;
let offlineData = {};

// Import Firebase
importScripts('https://www.gstatic.com/firebasejs/9.22.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.22.1/firebase-messaging-compat.js');

// Configuration Firebase
const firebaseConfig = {
  apiKey: "AIzaSyBn7VIddclO7KtrXb5sibCr9SjVLjOy-qI",
  authDomain: "theo1d.firebaseapp.com",
  projectId: "theo1d",
  storageBucket: "theo1d.firebasestorage.app",
  messagingSenderId: "269629842962",
  appId: "1:269629842962:web:a80a12b04448fe1e595acb",
  measurementId: "G-TNSG1XFMDZ"
};

// Initialiser Firebase
firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

console.log('🔥 Service Worker v5.2 initialisé');

// ============================================
// GESTION DES BADGES - CORRIGÉ
// ============================================
async function updateBadge(count) {
  try {
    badgeCount = Math.max(0, count);
    
    // 1. Mettre à jour le badge PWA
    if ('setAppBadge' in self.navigator) {
      if (badgeCount > 0) {
        await self.navigator.setAppBadge(badgeCount);
        console.log(`✅ Badge mis à jour: ${badgeCount}`);
      } else {
        await self.navigator.clearAppBadge();
        console.log('✅ Badge effacé');
      }
    }
    
    // 2. Sauvegarder dans IndexedDB
    await saveBadgeCount(badgeCount);
    
    // 3. Notifier tous les clients ouverts
    const clients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });
    
    clients.forEach(client => {
      client.postMessage({
        type: 'BADGE_UPDATED',
        count: badgeCount,
        timestamp: Date.now()
      });
    });
    
  } catch (error) {
    console.error('❌ Erreur badge:', error);
  }
}

// ============================================
// GESTION DES NOTIFICATIONS FIREBASE
// ============================================
messaging.onBackgroundMessage(async (payload) => {
  console.log('📱 [SW] Notification arrière-plan reçue:', payload);
  
  const data = payload.data || {};
  const notificationTitle = getNotificationTitle(data, payload);
  const notificationBody = getNotificationBody(data, payload);
  
  // Incrémenter le badge
  badgeCount++;
  await updateBadge(badgeCount);
  
  // Options de notification
  const options = {
    body: notificationBody,
    icon: '/icon-192x192.png',
    badge: '/icon-72x72.png',
    vibrate: [200, 100, 200],
    tag: data.type || 'general',
    renotify: true,
    requireInteraction: true,
    silent: false,
    timestamp: Date.now(),
    data: {
      ...data,
      notificationId: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      badgeCount: badgeCount
    },
    actions: [
      {
        action: 'view',
        title: '👁️ Voir',
        icon: '/icon-view-48x48.png'
      },
      {
        action: 'dismiss',
        title: '❌ Fermer',
        icon: '/icon-dismiss-48x48.png'
      }
    ]
  };
  
  // Afficher la notification
  await self.registration.showNotification(notificationTitle, options);
  
  // Sauvegarder dans IndexedDB
  await saveNotification({
    id: options.data.notificationId,
    title: notificationTitle,
    body: notificationBody,
    type: data.type || 'general',
    data: data,
    timestamp: Date.now(),
    read: false
  });
});

// ============================================
// GESTION DES CLICS SUR NOTIFICATIONS
// ============================================
self.addEventListener('notificationclick', (event) => {
  console.log('🔘 Notification cliquée:', event.notification.tag);
  
  event.notification.close();
  
  // Action "Fermer"
  if (event.action === 'dismiss') {
    badgeCount = Math.max(0, badgeCount - 1);
    updateBadge(badgeCount);
    
    // Marquer comme lue dans IndexedDB
    if (event.notification.data?.notificationId) {
      markNotificationAsRead(event.notification.data.notificationId);
    }
    return;
  }
  
  const data = event.notification.data || {};
  
  // Ouvrir/focus l'application
  event.waitUntil(
    self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    }).then(clientList => {
      // Chercher un onglet ouvert
      for (const client of clientList) {
        if (client.url.includes(self.location.origin)) {
          client.focus();
          client.postMessage({
            type: 'OPEN_NOTIFICATION',
            data: data,
            badgeCount: badgeCount
          });
          
          // Décrémenter le badge
          badgeCount = Math.max(0, badgeCount - 1);
          updateBadge(badgeCount);
          
          // Marquer comme lue
          if (data.notificationId) {
            markNotificationAsRead(data.notificationId);
          }
          
          return;
        }
      }
      
      // Ouvrir un nouvel onglet
      return self.clients.openWindow('/').then(newClient => {
        setTimeout(() => {
          newClient.postMessage({
            type: 'OPEN_NOTIFICATION',
            data: data,
            badgeCount: badgeCount
          });
        }, 1500);
        
        badgeCount = Math.max(0, badgeCount - 1);
        updateBadge(badgeCount);
        
        if (data.notificationId) {
          markNotificationAsRead(data.notificationId);
        }
      });
    })
  );
});

// ============================================
// COMMUNICATION AVEC LA PAGE
// ============================================
self.addEventListener('message', (event) => {
  const { type, data } = event.data || {};
  
  switch(type) {
    case 'UPDATE_BADGE':
      updateBadge(data?.count || 0);
      break;
      
    case 'GET_BADGE':
      event.ports[0]?.postMessage({ count: badgeCount });
      break;
      
    case 'CLEAR_BADGE':
      badgeCount = 0;
      updateBadge(0);
      break;
      
    case 'SAVE_OFFLINE_DATA':
      offlineData = data || {};
      break;
      
    case 'GET_OFFLINE_DATA':
      event.ports[0]?.postMessage(offlineData);
      break;
      
    case 'SYNC_COMPLETE':
      console.log('✅ Synchronisation terminée');
      break;
  }
});

// ============================================
// GESTION HORS LIGNE
// ============================================
self.addEventListener('fetch', (event) => {
  const request = event.request;
  
  // Stratégie Network First avec fallback cache
  event.respondWith(
    fetch(request)
      .then(response => {
        // Mettre en cache les réponses GET
        if (request.method === 'GET' && response.ok) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(request, responseClone);
          });
        }
        return response;
      })
      .catch(() => {
        // En cas d'échec, essayer le cache
        return caches.match(request).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          
          // Pour les requêtes API, retourner les données hors ligne
          if (request.url.includes('/api/') || request.url.includes('firebase')) {
            return new Response(JSON.stringify({
              offline: true,
              data: offlineData
            }), {
              headers: { 'Content-Type': 'application/json' }
            });
          }
          
          // Fallback vers index.html
          return caches.match('/index.html');
        });
      })
  );
});

// ============================================
// INSTALLATION ET ACTIVATION
// ============================================
self.addEventListener('install', (event) => {
  console.log('🔧 Installation SW v5.2');
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then(cache => {
        return cache.addAll([
          '/',
          '/index.html',
          '/manifest.json',
          '/icon-192x192.png',
          '/icon-512x512.png',
          '/icon-72x72.png',
          '/icon-badge-96x96.png'
        ]);
      }),
      self.skipWaiting()
    ])
  );
});

self.addEventListener('activate', (event) => {
  console.log('🚀 Activation SW v5.2');
  event.waitUntil(
    Promise.all([
      caches.keys().then(cacheNames => {
        return Promise.all(
          cacheNames.map(cacheName => {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
          })
        );
      }),
      self.clients.claim()
    ])
  );
});

// ============================================
// FONCTIONS UTILITAIRES
// ============================================
function getNotificationTitle(data, payload) {
  if (payload.notification?.title) return payload.notification.title;
  
  switch(data.type) {
    case 'grades': return '📊 Nouvelle note';
    case 'incidents': return '⚠️ Nouvel incident';
    case 'homework': return '📚 Nouveau devoir';
    case 'presence': return '📅 Présence';
    case 'communiques': return '📄 Communiqué';
    case 'payments': return '💰 Paiement';
    default: return 'CS La Colombe';
  }
}

function getNotificationBody(data, payload) {
  if (payload.notification?.body) return payload.notification.body;
  
  if (data.childName) {
    switch(data.type) {
      case 'grades': return `${data.childName}: Nouvelle note en ${data.subject || 'matière'}`;
      case 'incidents': return `${data.childName}: ${data.description || 'Incident signalé'}`;
      case 'homework': return `${data.childName}: ${data.subject || 'Nouveau devoir'}`;
      case 'presence': return `${data.childName}: ${data.status || 'Mise à jour présence'}`;
    }
  }
  
  return 'Nouvelle notification de CS La Colombe';
}

async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('NotificationDB', 2);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      
      if (!db.objectStoreNames.contains('badges')) {
        db.createObjectStore('badges', { keyPath: 'id' });
      }
      
      if (!db.objectStoreNames.contains('notifications')) {
        const store = db.createObjectStore('notifications', { keyPath: 'id' });
        store.createIndex('timestamp', 'timestamp');
        store.createIndex('read', 'read');
        store.createIndex('type', 'type');
      }
      
      if (!db.objectStoreNames.contains('offline')) {
        db.createObjectStore('offline', { keyPath: 'key' });
      }
    };
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveBadgeCount(count) {
  try {
    const db = await openDatabase();
    const tx = db.transaction(['badges'], 'readwrite');
    const store = tx.objectStore('badges');
    store.put({ id: 'badge_count', count, updated: Date.now() });
  } catch (error) {
    console.error('❌ Erreur sauvegarde badge:', error);
  }
}

async function saveNotification(notification) {
  try {
    const db = await openDatabase();
    const tx = db.transaction(['notifications'], 'readwrite');
    const store = tx.objectStore('notifications');
    store.put(notification);
  } catch (error) {
    console.error('❌ Erreur sauvegarde notification:', error);
  }
}

async function markNotificationAsRead(notificationId) {
  try {
    const db = await openDatabase();
    const tx = db.transaction(['notifications'], 'readwrite');
    const store = tx.objectStore('notifications');
    const notification = await store.get(notificationId);
    if (notification) {
      notification.read = true;
      store.put(notification);
    }
  } catch (error) {
    console.error('❌ Erreur marquage notification:', error);
  }
}

console.log('✅ Service Worker v5.2 chargé - Badges et offline activés');