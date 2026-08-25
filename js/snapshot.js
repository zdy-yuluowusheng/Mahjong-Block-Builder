/**
 * @file 快照核心管理器模块 (支持本地 file:// 及线上多用户隔离部署)
 * @description 提供场景快照提取、还原、浏览器本地沙箱多存档管理、物理模拟前自动暂存以及 JSON 图纸文件导入导出
 */

window.MJM = window.MJM || {};

(function (MJM) {
  /** 本地 LocalStorage 存储键名 */
  const STORAGE_KEY = 'MJM_MAHJONG_SNAPSHOTS_V1';

  /**
   * 麻将积木快照管理器
   */
  class SnapshotManager {
    constructor() {
      /** @type {Object|null} 物理模拟前自动拍摄的临时快照 */
      this.prePhysicsSnapshot = null;
    }

    /**
     * 捕获当前 3D 桌面场景中的所有麻将牌状态并生成快照对象
     * @param {string} [name='未命名快照'] - 快照名称
     * @returns {Object} 场景快照数据对象
     * @throws {Error} 若场景中没有任何牌则抛出空场景异常
     */
    captureCurrent(name = '未命名快照') {
      const placedTiles = MJM.GameState.placedTiles || [];
      if (placedTiles.length === 0) {
        throw new Error('当前桌面没有任何麻将，无法创建快照！');
      }

      const snapshot = {
        version: '1.0',
        id: 'snap_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        name: name.trim() || `快照_${new Date().toLocaleTimeString()}`,
        createTime: Date.now(),
        deckCount: MJM.GameState.deckCount || 1,
        tileCount: placedTiles.length,
        tiles: placedTiles.map(t => ({
          tileId: t.tileId,
          theme: t.theme || t.mesh?.userData?.theme || 'green',
          x: Number(t.mesh.position.x.toFixed(3)),
          y: Number(t.mesh.position.y.toFixed(3)),
          z: Number(t.mesh.position.z.toFixed(3)),
          pose: t.pose || 'flat',
          rotSteps: t.rotSteps !== undefined ? t.rotSteps : 0
        }))
      };

      return snapshot;
    }

    /**
     * 校验快照数据结构的完整性与合法性
     * @param {Object} data - 待校验的快照对象
     * @returns {boolean} 校验通过返回 true
     * @throws {Error} 若数据结构缺失或非法则抛出详细错误原因
     */
    validateSnapshot(data) {
      if (!data || typeof data !== 'object') {
        throw new Error('无效的快照数据格式');
      }
      if (!Array.isArray(data.tiles) || data.tiles.length === 0) {
        throw new Error('快照中未包含任何麻将牌数据');
      }
      for (let i = 0; i < data.tiles.length; i++) {
        const item = data.tiles[i];
        if (!item.tileId || typeof item.x !== 'number' || typeof item.y !== 'number' || typeof item.z !== 'number') {
          throw new Error(`快照第 ${i + 1} 张牌数据格式异常`);
        }
      }
      return true;
    }

    /**
     * 根据快照数据在 3D 场景中完整重建所有麻将与物理刚体
     * @param {Object} snapshot - 快照数据对象
     * @param {Object} gameApp - 游戏主应用实例 (MJM.GameApp)
     * @returns {boolean} 重建成功返回 true
     * @throws {Error} 若快照数据异常或 gameApp 缺失则抛出错误
     */
    restore(snapshot, gameApp) {
      this.validateSnapshot(snapshot);

      if (!gameApp || !gameApp.scene || !gameApp.physics) {
        throw new Error('游戏主应用上下文尚未就绪');
      }

      // 1. 如果当前处于物理模拟中，先退出物理模式
      if (MJM.GameState.isPhysicsRunning) {
        gameApp.togglePhysicsMode();
      }

      // 2. 清除所有投射物与场景中的现有麻将
      gameApp.physics.clearProjectiles(gameApp.scene);
      MJM.GameState.placedTiles.forEach(t => {
        gameApp.scene.remove(t.mesh);
        gameApp.physics.removeBody(t.body);
      });
      MJM.GameState.placedTiles = [];
      MJM.GameState.undoStack = [];
      MJM.GameState.heightOffset = 0;

      // 3. 计算所需牌副数并动态同步库存容量
      const requiredDeck = Math.max(snapshot.deckCount || 1, Math.ceil(snapshot.tileCount / 136) || 1);
      const targetDeck = Math.min(4, Math.max(1, requiredDeck));
      MJM.initInventoryWithDeck(targetDeck);

      // 同步 UI 上的牌副数按钮高亮
      document.querySelectorAll('.deck-btn').forEach(btn => {
        const deckVal = parseInt(btn.dataset.deck, 10);
        if (deckVal === targetDeck) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });

      // 4. 批量生成并放置麻将牌与刚体（保留每张牌独立样式）
      snapshot.tiles.forEach(item => {
        const tileId = item.tileId;
        const theme = item.theme || 'green';
        const x = item.x;
        const y = item.y;
        const z = item.z;
        const pose = item.pose || 'flat';
        const rotSteps = item.rotSteps || 0;

        const mesh = MJM.tileFactory.createTileMesh(tileId, theme);
        const euler = new THREE.Euler(0, 0, 0, 'YXZ');
        if (pose === 'flat') {
          euler.x = -Math.PI / 2;
          euler.y = (rotSteps * Math.PI) / 2;
        } else if (pose === 'back') {
          euler.x = Math.PI / 2;
          euler.y = (rotSteps * Math.PI) / 2;
        } else if (pose === 'standing') {
          euler.x = 0;
          euler.y = (rotSteps * Math.PI) / 2;
        } else if (pose === 'side') {
          euler.z = Math.PI / 2;
          euler.y = (rotSteps * Math.PI) / 2;
        }

        mesh.position.set(x, y, z);
        mesh.quaternion.setFromEuler(euler);
        gameApp.scene.add(mesh);

        const body = gameApp.physics.createTileBody(
          x, y, z, mesh.quaternion,
          MJM.tileFactory.sizeX / 2,
          MJM.tileFactory.sizeY / 2,
          MJM.tileFactory.sizeZ / 2
        );

        const tileRecord = {
          id: 'tile_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
          tileId: tileId,
          theme: theme,
          mesh: mesh,
          body: body,
          pose: pose,
          rotSteps: rotSteps
        };

        mesh.userData.placedId = tileRecord.id;
        MJM.GameState.placedTiles.push(tileRecord);

        // 扣减对应牌型库存
        if (MJM.GameState.inventory[tileId] !== undefined) {
          MJM.GameState.inventory[tileId] = Math.max(0, MJM.GameState.inventory[tileId] - 1);
        }
      });

      // 5. 刷新 UI 与虚影
      gameApp.ui.updateInventoryUI();
      gameApp.updateGhostPlacement();
      MJM.soundEngine.playSnap();

      return true;
    }

    /**
     * 从浏览器本地存储 (LocalStorage) 读取全部已保存快照列表
     * @returns {Array<Object>} 快照对象列表
     * @throws {never} 内部静默捕获异常并返回空数组
     */
    getStoredSnapshots() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (err) {
        console.error('[SnapshotManager] 读取本地快照失败:', err);
        return [];
      }
    }

    /**
     * 将当前场景快照持久化保存至浏览器本地存储
     * @param {string} [name] - 快照名称
     * @returns {Object} 保存成功的快照对象
     * @throws {Error} 若场景为空或保存过程出错则抛出异常
     */
    saveToStorage(name) {
      const snapshot = this.captureCurrent(name);
      const list = this.getStoredSnapshots();

      // 最多支持保存 30 个本地快照，超出则移除最早未固定的快照
      if (list.length >= 30) {
        list.pop();
      }

      list.unshift(snapshot);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return snapshot;
    }

    /**
     * 根据快照 ID 删除指定的本地快照
     * @param {string} id - 快照唯一标识 ID
     * @returns {boolean} 删除成功返回 true
     * @throws {Error} 若未找到对应快照或删除失败抛出异常
     */
    deleteFromStorage(id) {
      const list = this.getStoredSnapshots().filter(item => item.id !== id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    }

    /**
     * 重命名已存在的本地快照
     * @param {string} id - 快照唯一标识 ID
     * @param {string} newName - 新名称
     * @returns {boolean} 重命名成功返回 true
     * @throws {Error} 若未找到快照或新名称为空则抛出异常
     */
    renameSnapshot(id, newName) {
      if (!newName || !newName.trim()) {
        throw new Error('快照名称不能为空');
      }
      const list = this.getStoredSnapshots();
      const target = list.find(item => item.id === id);
      if (!target) {
        throw new Error('未找到目标快照');
      }
      target.name = newName.trim();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    }

    /**
     * 将快照数据导出并下载为 JSON 文件
     * @param {Object} [snapshot] - 待导出的快照对象，若为空则自动捕获当前桌面
     * @returns {void}
     * @throws {Error} 若无快照可导出则抛出异常
     */
    exportToFile(snapshot) {
      const data = snapshot || this.captureCurrent('麻将搭建图纸');
      this.validateSnapshot(data);

      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const safeName = (data.name || '麻将积木图纸').replace(/[\\/:*?"<>|]/g, '_');
      const filename = `${safeName}_${new Date().toISOString().slice(0, 10)}.json`;

      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    /**
     * 读取外部 JSON 图纸文件并解析为快照数据对象
     * @param {File} file - 用户选择的 JSON 文件对象
     * @returns {Promise<Object>} 解析成功的快照数据对象
     * @throws {Error} 若文件读取或 JSON 解析失败则返回 rejected promise
     */
    importFromFile(file) {
      return new Promise((resolve, reject) => {
        if (!file) {
          reject(new Error('未选择任何文件'));
          return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const data = JSON.parse(e.target.result);
            this.validateSnapshot(data);
            resolve(data);
          } catch (err) {
            reject(new Error('图纸文件解析失败：' + (err.message || '格式不合法')));
          }
        };
        reader.onerror = () => {
          reject(new Error('读取文件时发生错误'));
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    /**
     * 设置/记录物理模拟前的自动暂存快照
     * @param {Object|null} snapshot - 快照数据
     * @returns {void}
     */
    setPrePhysicsSnapshot(snapshot) {
      this.prePhysicsSnapshot = snapshot;
    }

    /**
     * 获取物理模拟前的自动暂存快照
     * @returns {Object|null}
     */
    getPrePhysicsSnapshot() {
      return this.prePhysicsSnapshot;
    }
  }

  // 实例化并挂载到全局命名空间
  MJM.snapshotManager = new SnapshotManager();
  MJM.SnapshotManager = SnapshotManager;

})(window.MJM);
