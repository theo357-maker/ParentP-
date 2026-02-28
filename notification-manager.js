// notification-manager.js - Gestionnaire de notifications optimisé
class NotificationManager {
  constructor() {
    this.notifications = [];
    this.unreadCount = 0;
    this.initialized = false;
    this.processedIds = new Set();
    this.listeners = {};
  }

  // Initialiser
  async initialize() {
    if (this.initialized) return;
    
    console.log('🔔 Initialisation du gestionnaire de notifications');
    
    // Charger les notifications
    await this.loadNotifications();
    
    // Configurer les écouteurs
    this.setupServiceWorkerListener();
    this.setupCleanupTimer();
    
    // Mettre à jour le badge
    this.updateBadge();
    
    this.initialized = true;
    console.log(`✅ Gestionnaire initialisé: ${this.notifications.length} notifications, ${this.unreadCount} non lues`);
  }

  // Charger depuis localStorage
  async loadNotifications() {
    try {
      const saved = localStorage.getItem('parent_notifications');
      if (saved) {
        const parsed = JSON.parse(saved);
        
        // Éliminer les doublons par ID
        const uniqueMap = new Map();
        parsed.forEach(n => {
          if (n.id && !uniqueMap.has(n.id)) {
            uniqueMap.set(n.id, n);
          }
        });
        
        this.notifications = Array.from(uniqueMap.values());
        
        // Trier par date (plus récent d'abord)
        this.notifications.sort((a, b) => {
          const dateA = new Date(a.timestamp || 0).getTime();
          const dateB = new Date(b.timestamp || 0).getTime();
          return dateB - dateA;
        });
        
        // Compter les non lues
        this.unreadCount = this.notifications.filter(n => !n.read).length;
        
        console.log(`📊 Notifications chargées: ${this.notifications.length} total, ${this.unreadCount} non lues`);
      }
    } catch (error) {
      console.error('❌ Erreur chargement notifications:', error);
      this.notifications = [];
      this.unreadCount = 0;
    }
  }

  // Ajouter une notification (sans doublon)
  addNotification(notification) {
    if (!notification || !notification.id) {
      console.warn('⚠️ Notification sans ID ignorée');
      return false;
    }

    // Vérifier si l'ID existe déjà
    const existingIndex = this.notifications.findIndex(n => n.id === notification.id);
    
    if (existingIndex !== -1) {
      console.log(`ℹ️ Notification ${notification.id} existe déjà, mise à jour`);
      // Mettre à jour sans créer de doublon
      this.notifications[existingIndex] = {
        ...this.notifications[existingIndex],
        ...notification,
        updatedAt: new Date().toISOString()
      };
      
      // Vérifier si l'état de lecture a changé
      const wasRead = this.notifications[existingIndex].read;
      const isRead = notification.read;
      
      if (!wasRead && isRead) {
        this.unreadCount = Math.max(0, this.unreadCount - 1);
      } else if (wasRead && !isRead) {
        this.unreadCount++;
      }
    } else {
      // Nouvelle notification
      console.log(`➕ Nouvelle notification: ${notification.id}`);
      this.notifications.unshift(notification);
      
      if (!notification.read) {
        this.unreadCount++;
      }
    }
    
    // Nettoyer les anciennes (plus de 4 jours)
    this.cleanupOldNotifications();
    
    // Sauvegarder
    this.save();
    
    // Mettre à jour l'affichage
    this.updateBadge();
    this.updateInterface();
    
    return true;
  }

  // Nettoyer les notifications de plus de 4 jours
  cleanupOldNotifications() {
    const now = Date.now();
    const fourDaysMs = 4 * 24 * 60 * 60 * 1000;
    
    const beforeCount = this.notifications.length;
    
    this.notifications = this.notifications.filter(notification => {
      const timestamp = notification.timestamp ? new Date(notification.timestamp).getTime() : now;
      return (now - timestamp) <= fourDaysMs;
    });
    
    const afterCount = this.notifications.length;
    
    if (beforeCount !== afterCount) {
      console.log(`🧹 Nettoyage: ${beforeCount - afterCount} notifications supprimées`);
    }
  }

  // Marquer comme lue
  markAsRead(notificationId) {
    const notification = this.notifications.find(n => n.id === notificationId);
    
    if (notification && !notification.read) {
      notification.read = true;
      this.unreadCount = Math.max(0, this.unreadCount - 1);
      
      this.save();
      this.updateBadge();
      this.updateInterface();
      
      console.log(`✅ Notification ${notificationId} marquée comme lue`);
      return true;
    }
    
    return false;
  }

  // Marquer tout comme lu
  markAllAsRead() {
    let changed = false;
    
    this.notifications.forEach(n => {
      if (!n.read) {
        n.read = true;
        changed = true;
      }
    });
    
    if (changed) {
      this.unreadCount = 0;
      this.save();
      this.updateBadge();
      this.updateInterface();
      console.log('✅ Toutes les notifications marquées comme lues');
    }
  }

  // Supprimer une notification
  deleteNotification(notificationId) {
    const index = this.notifications.findIndex(n => n.id === notificationId);
    
    if (index !== -1) {
      const wasUnread = !this.notifications[index].read;
      
      this.notifications.splice(index, 1);
      
      if (wasUnread) {
        this.unreadCount = Math.max(0, this.unreadCount - 1);
      }
      
      this.save();
      this.updateBadge();
      this.updateInterface();
      
      console.log(`🗑️ Notification ${notificationId} supprimée`);
      return true;
    }
    
    return false;
  }

  // Mettre à jour le badge
  updateBadge() {
    // Mise à jour du compteur dans l'interface
    const badgeElement = document.getElementById('notification-count');
    if (badgeElement) {
      if (this.unreadCount > 0) {
        badgeElement.textContent = this.unreadCount > 99 ? '99+' : this.unreadCount;
        badgeElement.classList.remove('hidden');
        
        // Animation
        const bell = document.getElementById('notification-bell');
        if (bell) {
          bell.classList.add('pulse-animation');
          setTimeout(() => bell.classList.remove('pulse-animation'), 3000);
        }
      } else {
        badgeElement.classList.add('hidden');
      }
    }
    
    // Mise à jour du badge PWA
    if ('setAppBadge' in navigator) {
      if (this.unreadCount > 0) {
        navigator.setAppBadge(this.unreadCount).catch(err => 
          console.warn('Erreur setAppBadge:', err)
        );
      } else {
        navigator.clearAppBadge().catch(err => 
          console.warn('Erreur clearAppBadge:', err)
        );
      }
    }
    
    // Notification au Service Worker
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'UPDATE_BADGE',
        count: this.unreadCount
      });
    }
  }

  // Mettre à jour l'interface
  updateInterface() {
    // Si on est sur la page des notifications, rafraîchir l'affichage
    if (document.getElementById('notifications-page')?.classList.contains('active')) {
      this.displayNotifications();
    }
  }

  // Afficher les notifications dans l'interface
  displayNotifications(filter = 'all') {
    const container = document.getElementById('notifications-list-container');
    if (!container) return;
    
    let filtered = this.notifications;
    
    if (filter !== 'all') {
      filtered = this.notifications.filter(n => n.type === filter);
    }
    
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="no-data">
          <i class="fas fa-bell-slash"></i>
          <h3>Aucune notification</h3>
          <p>Vous n'avez aucune notification pour le moment.</p>
        </div>
      `;
      return;
    }
    
    let html = '';
    const now = Date.now();
    const fourDaysMs = 4 * 24 * 60 * 60 * 1000;
    
    filtered.forEach(notification => {
      const timestamp = new Date(notification.timestamp || notification.createdAt || now);
      const dateStr = timestamp.toLocaleDateString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
      
      // Vérifier si la notification est expirée
      const isExpired = (now - timestamp.getTime()) > fourDaysMs;
      
      if (isExpired && notification.read) {
        return; // Ne pas afficher les notifications expirées lues
      }
      
      const icon = this.getIconForType(notification.type);
      const badgeClass = this.getBadgeClass(notification.type);
      
      html += `
        <div class="notification-item ${!notification.read ? 'unread' : 'read'}" 
             data-id="${notification.id}" 
             data-expires="${timestamp.getTime() + fourDaysMs}">
          <div class="notification-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <i class="${icon}" style="color: var(--${badgeClass});"></i>
              <strong>${notification.title || 'Notification'}</strong>
              <span class="badge badge-${badgeClass}">${this.getTypeLabel(notification.type)}</span>
            </div>
            <div>
              ${!notification.read ? '<span class="badge badge-danger">Nouveau</span>' : ''}
              <small style="color: #666; margin-left: 10px;">${dateStr}</small>
            </div>
          </div>
          <div class="notification-body">
            <p>${notification.body || ''}</p>
            ${notification.data?.childName ? 
              `<p><small>Enfant: <strong>${notification.data.childName}</strong></small></p>` : ''}
          </div>
          <div class="notification-actions">
            ${!notification.read ? 
              `<button class="btn btn-success btn-sm" onclick="window.notificationManager.markAsRead('${notification.id}')">
                <i class="fas fa-check"></i> Marquer comme lu
               </button>` : ''}
            <button class="btn btn-info btn-sm" onclick="window.notificationManager.viewNotification('${notification.id}')">
              <i class="fas fa-eye"></i> Voir
            </button>
            <button class="btn btn-danger btn-sm" onclick="window.notificationManager.deleteNotification('${notification.id}')">
              <i class="fas fa-trash"></i> Supprimer
            </button>
          </div>
        </div>
      `;
    });
    
    container.innerHTML = html;
  }

  // Voir une notification
  viewNotification(notificationId) {
    const notification = this.notifications.find(n => n.id === notificationId);
    
    if (notification) {
      // Marquer comme lue
      if (!notification.read) {
        this.markAsRead(notificationId);
      }
      
      // Naviguer vers la page
      if (notification.data?.page) {
        const link = document.querySelector(`.nav-menu a[data-page="${notification.data.page}"]`);
        if (link) link.click();
        
        // Sélectionner l'enfant
        if (notification.data.childId) {
          setTimeout(() => {
            const selector = document.getElementById(`${notification.data.page}-child-selector`);
            if (selector) {
              selector.value = notification.data.childId;
              selector.dispatchEvent(new Event('change'));
            }
          }, 500);
        }
      }
    }
  }

  // Sauvegarder
  save() {
    try {
      // Garder seulement les notifications récentes
      const toSave = this.notifications.slice(0, 100);
      localStorage.setItem('parent_notifications', JSON.stringify(toSave));
    } catch (error) {
      console.error('❌ Erreur sauvegarde:', error);
    }
  }

  // Écouter les messages du Service Worker
  setupServiceWorkerListener() {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data.type === 'BADGE_UPDATED') {
          this.unreadCount = event.data.count;
          this.updateBadge();
        }
        
        if (event.data.type === 'OPEN_NOTIFICATION') {
          const data = event.data.data;
          if (data?.page) {
            const link = document.querySelector(`.nav-menu a[data-page="${data.page}"]`);
            if (link) link.click();
          }
        }
      });
    }
  }

  // Timer de nettoyage
  setupCleanupTimer() {
    setInterval(() => {
      this.cleanupOldNotifications();
      this.save();
      this.updateBadge();
    }, 6 * 60 * 60 * 1000); // Toutes les 6 heures
  }

  // Utilitaires
  getIconForType(type) {
    const icons = {
      'grades': 'fas fa-chart-line',
      'incidents': 'fas fa-exclamation-triangle',
      'homework': 'fas fa-book',
      'presence': 'fas fa-calendar-check',
      'communiques': 'fas fa-newspaper',
      'payments': 'fas fa-money-bill',
      'messages': 'fas fa-envelope',
      'test': 'fas fa-bell'
    };
    return icons[type] || 'fas fa-bell';
  }

  getBadgeClass(type) {
    const classes = {
      'grades': 'success',
      'incidents': 'danger',
      'homework': 'warning',
      'presence': 'info',
      'communiques': 'primary',
      'payments': 'info',
      'messages': 'primary',
      'test': 'secondary'
    };
    return classes[type] || 'primary';
  }

  getTypeLabel(type) {
    const labels = {
      'grades': 'Note',
      'incidents': 'Incident',
      'homework': 'Devoir',
      'presence': 'Présence',
      'communiques': 'Communiqué',
      'payments': 'Paiement',
      'messages': 'Message',
      'test': 'Test'
    };
    return labels[type] || 'Notification';
  }
}

// Instance unique
window.notificationManager = new NotificationManager();