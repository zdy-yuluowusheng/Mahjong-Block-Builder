/**
 * @file UI 交互与视图管理模块 (支持本地 file:// 双击免服务器运行)
 * @description 负责牌库托盘卡片渲染、分类标签过滤、牌副数切换、姿态同步与 Toast 提示
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class UIManager {
    /**
     * 初始化 UI 管理器
     * @param {Object} callbacks 回调函数集合
     * @param {function(): void} callbacks.onTileSelected 选牌变更回调
     * @param {function(number): void} callbacks.onDeckChanged 牌副数变更回调
     * @param {function(string): void} callbacks.onPoseChanged 摆放姿态变更回调
     */
    constructor(callbacks = {}) {
      this.callbacks = callbacks;
      this.currentFilter = 'all';

      this.initEventListeners();
    }

    /**
     * 注册 UI 基础事件监听
     * @private
     * @returns {void}
     */
    initEventListeners() {
      // 分类标签切换
      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.currentFilter = btn.dataset.filter || 'all';
          this.renderInventoryDock(this.currentFilter);
        });
      });

      // 牌副数切换 (1~4 副)
      document.querySelectorAll('.deck-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const deckNum = parseInt(e.target.dataset.deck, 10);
          document.querySelectorAll('.deck-btn').forEach(b => b.classList.remove('active'));
          e.target.classList.add('active');

          MJM.initInventoryWithDeck(deckNum);
          this.updateInventoryUI();
          MJM.soundEngine.playSnap();
          this.showToast(`🎴 已切换为【${deckNum} 副牌】（共 ${136 * deckNum} 张）`);

          if (this.callbacks.onDeckChanged) {
            this.callbacks.onDeckChanged(deckNum);
          }
        });
      });

      // 姿态按钮切换
      document.querySelectorAll('.pose-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const pose = e.target.dataset.pose;
          MJM.GameState.currentPose = pose;
          this.updatePoseUI();
          MJM.soundEngine.playSnap();

          if (this.callbacks.onPoseChanged) {
            this.callbacks.onPoseChanged(pose);
          }
        });
      });
    }

    /**
     * 渲染底部牌库托盘卡片列表
     * @param {string} [filter='all'] 筛选分类: 'all' | 'wan' | 'tong' | 'tiao' | 'zi'
     * @returns {void}
     */
    renderInventoryDock(filter = 'all') {
      const grid = document.getElementById('tile-dock-grid');
      if (!grid) return;
      grid.innerHTML = '';

      const filtered = MJM.TILE_DEFINITIONS.filter(t => {
        if (filter === 'all') return true;
        return t.type === filter;
      });

      filtered.forEach(def => {
        const count = MJM.GameState.inventory[def.id] || 0;
        const card = document.createElement('div');
        card.className = `tile-card ${def.id === MJM.GameState.selectedTileId ? 'selected' : ''} ${count === 0 ? 'empty' : ''}`;
        card.dataset.tileId = def.id;

        const img = document.createElement('img');
        img.className = 'tile-canvas-preview';
        img.src = MJM.textureGen.getDataURL(def.id);
        card.appendChild(img);

        const badge = document.createElement('div');
        badge.className = `tile-badge ${count === 0 ? 'zero' : ''}`;
        badge.textContent = `x${count}`;
        card.appendChild(badge);

        card.addEventListener('click', () => {
          MJM.GameState.selectedTileId = def.id;
          const nameEl = document.getElementById('current-tile-name');
          if (nameEl) nameEl.textContent = def.name;
          document.querySelectorAll('.tile-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          MJM.soundEngine.playSnap();

          if (this.callbacks.onTileSelected) {
            this.callbacks.onTileSelected(def.id);
          }
        });

        grid.appendChild(card);
      });
    }

    /**
     * 局部更新库存数量角标与面板计数
     * @returns {void}
     */
    updateInventoryUI() {
      const placedCount = MJM.GameState.placedTiles.length;
      const placedCountEl = document.getElementById('placed-count');
      if (placedCountEl) placedCountEl.textContent = placedCount;

      document.querySelectorAll('.tile-card').forEach(card => {
        const tileId = card.dataset.tileId;
        const count = MJM.GameState.inventory[tileId] || 0;
        const badge = card.querySelector('.tile-badge');
        if (badge) {
          badge.textContent = `x${count}`;
          if (count === 0) {
            badge.classList.add('zero');
            card.classList.add('empty');
          } else {
            badge.classList.remove('zero');
            card.classList.remove('empty');
          }
        }
      });
    }

    /**
     * 更新姿态 UI 按钮高亮激活状态
     * @returns {void}
     */
    updatePoseUI() {
      document.querySelectorAll('.pose-btn').forEach(btn => {
        if (btn.dataset.pose === MJM.GameState.currentPose) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }

    /**
     * 屏幕提示 Toast
     * @param {string} msg 提示文本
     * @returns {void}
     */
    showToast(msg) {
      const toast = document.getElementById('toast');
      if (!toast) return;
      toast.textContent = msg;
      toast.classList.add('show');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        toast.classList.remove('show');
      }, 2200);
    }

    /**
     * 根据牌型 ID 获取其中文名称
     * @param {string} tileId 牌唯一标识
     * @returns {string} 牌中文名称
     */
    getTileName(tileId) {
      const found = MJM.TILE_DEFINITIONS.find(t => t.id === tileId);
      return found ? found.name : tileId;
    }
  }

  // 挂载到全局命名空间
  MJM.UIManager = UIManager;

})(window.MJM);
