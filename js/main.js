/**
 * @file 游戏主应用核心总控模块 (支持本地 file:// 双击免服务器运行)
 * @description 组装 3D 渲染器、摄像机控制器、物理管理器、模型工厂、图纸算法、全局防穿模碰撞检测引擎、智能顺延选牌与 UI 管理器
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class GameApp {
    /**
     * 初始化游戏主应用
     */
    constructor() {
      this.container = document.getElementById('canvas-container');
      this.width = window.innerWidth;
      this.height = window.innerHeight;

      // 确保牌库库存初始化完整 (默认 1 副 136 张，每种牌 4 张)
      MJM.initInventoryWithDeck(MJM.GameState.deckCount || 1);
      MJM.GameState.selectedTileId = 'wan_1'; // 默认选定一万

      this.initThree();
      this.physics = new MJM.PhysicsManager();
      this.physicsClock = new THREE.Clock();
      this.table = new MJM.TableManager(this.scene, this.camera, this.controls);

      this.ghostMesh = MJM.tileFactory.createGhostMesh();
      this.scene.add(this.ghostMesh);

      this.ui = new MJM.UIManager({
        onTileSelected: () => this.updateGhostPlacement(),
        onDeckChanged: () => this.updateGhostPlacement(),
        onPoseChanged: (pose) => {
          const names = { flat: '平放 (Flat)', back: '背放 (Back)', standing: '竖立 (Domino)', side: '侧立 (Side)' };
          this.ui.showToast(`📐 姿态切换为：${names[pose] || pose}`);
          this.updateGhostPlacement();
        },
        onSelectBlueprint: (bpKey) => {
          this.loadBlueprint(bpKey);
        },
        onSaveSnapshot: (name) => {
          try {
            const snap = MJM.snapshotManager.saveToStorage(name);
            this.ui.renderSnapshotList();
            this.ui.showToast(`💾 已保存快照【${snap.name}】（共 ${snap.tileCount} 张）`);
          } catch (err) {
            this.ui.showToast(`⚠️ 保存失败：${err.message}`);
          }
        },
        onLoadSnapshot: (snapshot) => {
          try {
            MJM.snapshotManager.restore(snapshot, this);
            this.ui.showToast(`📂 已成功载入快照【${snapshot.name}】（共 ${snapshot.tileCount} 张）`);
          } catch (err) {
            this.ui.showToast(`⚠️ 载入失败：${err.message}`);
          }
        },
        onExportCurrent: () => {
          try {
            MJM.snapshotManager.exportToFile();
            this.ui.showToast('📤 已导出当前桌面图纸文件');
          } catch (err) {
            this.ui.showToast(`⚠️ 导出失败：${err.message}`);
          }
        },
        onImportFile: (file) => {
          MJM.snapshotManager.importFromFile(file)
            .then(data => {
              MJM.snapshotManager.restore(data, this);
              this.ui.closeSnapshotModal();
              this.ui.showToast(`📥 成功导入并载入图纸【${data.name || file.name}】！`);
            })
            .catch(err => {
              this.ui.showToast(`⚠️ 导入失败：${err.message}`);
            });
        },
        onResetPhysics: () => {
          this.resetToPrePhysics();
        }
      });

      this.initInteractions();
      this.initControlButtons();

      // 默认选中经典翡翠绿材质
      MJM.tileFactory.updateTheme('green');
      MJM.GameState.currentTheme = 'green';
      MJM.tileFactory.updateGhostTheme(this.ghostMesh, 'green');

      this.ui.renderInventoryDock('all');
      this.ui.updateInventoryUI();
      this.updateGhostPlacement();

      this.animate = this.animate.bind(this);
      requestAnimationFrame(this.animate);

      window.addEventListener('resize', this.onWindowResize.bind(this));
      this.ui.showToast('🀄 积木麻将已就绪！已开启用尽自动顺延选牌');
    }

    /**
     * 初始化 Three.js 核心渲染系统
     * @private
     * @returns {void}
     */
    initThree() {
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x060911);
      this.scene.fog = new THREE.Fog(0x060911, 75, 240);

      this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.1, 300);
      this.camera.position.set(0, 32, 44);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.85;
      if (THREE.sRGBEncoding) {
        this.renderer.outputEncoding = THREE.sRGBEncoding;
      }
      this.container.appendChild(this.renderer.domElement);

      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
      this.controls.minDistance = 6;
      this.controls.maxDistance = 140;
      this.controls.target.set(0, 2, 0);

      this.raycaster = new THREE.Raycaster();
      this.mouse = new THREE.Vector2();
    }

    /**
     * 注册交互事件（鼠标移动、滚轮高度微调、轻触点击放置、触屏手势与快捷键）
     * @private
     * @returns {void}
     */
    initInteractions() {
      // 触控交互辅助变量：用于精准区分短按轻触 (Tap) 与拖拽转动视角 (Orbit Drag)
      const activePointers = new Set();
      let tapPointerId = null;
      let touchStartX = 0;
      let touchStartY = 0;
      let touchStartTime = 0;
      let isTouchDragging = false;

      // 全局首触解锁 Web Audio 上下文（解决 iOS / 微信浏览器音频限制）
      const unlockAudio = () => {
        MJM.soundEngine.initContext();
        window.removeEventListener('touchstart', unlockAudio);
        window.removeEventListener('pointerdown', unlockAudio);
      };
      window.addEventListener('touchstart', unlockAudio, { passive: true });
      window.addEventListener('pointerdown', unlockAudio, { passive: true });

      // 鼠标移动更新虚影（仅在鼠标设备上激活，避免触屏晃动）
      window.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') {
          this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
          this.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
          this.updateGhostPlacement();
        }
      });

      // 滚轮高度微调
      window.addEventListener('wheel', (e) => {
        if (MJM.GameState.activeTool === 'place' && !MJM.GameState.isPhysicsRunning) {
          if (e.shiftKey) {
            e.preventDefault();
            MJM.GameState.heightOffset += e.deltaY < 0 ? 0.4 : -0.4;
            MJM.GameState.heightOffset = Math.max(0, Math.min(20, MJM.GameState.heightOffset));
            this.updateGhostPlacement();
            this.ui.showToast(`📏 悬浮高度偏移: +${MJM.GameState.heightOffset.toFixed(1)}`);
          }
        }
      }, { passive: false });

      // 记录按下起点坐标与时间
      this.renderer.domElement.addEventListener('pointerdown', (e) => {
        activePointers.add(e.pointerId);
        if (activePointers.size !== 1 || e.isPrimary === false) {
          tapPointerId = null;
          isTouchDragging = true;
          return;
        }
        tapPointerId = e.pointerId;
        touchStartX = e.clientX;
        touchStartY = e.clientY;
        touchStartTime = performance.now();
        isTouchDragging = false;

        // 若当前处于移动端且底部牌库托盘展开，用户触摸画布操作时自动收起
        if (this.ui.isMobile() && this.ui.isDockExpanded()) {
          this.ui.collapseDock();
        }
      });

      // 检测拖动距离
      this.renderer.domElement.addEventListener('pointermove', (e) => {
        if (e.pointerId !== tapPointerId) return;
        const dist = Math.hypot(e.clientX - touchStartX, e.clientY - touchStartY);
        if (dist > 10) {
          isTouchDragging = true;
        }
      });

      // 响应轻触点击放置
      this.renderer.domElement.addEventListener('pointerup', (e) => {
        activePointers.delete(e.pointerId);
        const isTapPointer = e.pointerId === tapPointerId;
        if (isTapPointer) tapPointerId = null;
        if (!isTapPointer || activePointers.size > 0) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        const duration = performance.now() - touchStartTime;
        const dist = Math.hypot(e.clientX - touchStartX, e.clientY - touchStartY);

        // 如果拖动距离 < 12 像素且按压时间 < 380ms，判定为轻触点击 (Tap)
        if (!isTouchDragging && dist < 12 && duration < 380) {
          this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
          this.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
          this.updateGhostPlacement();
          this.handleCanvasClick();
        }
      });

      const cancelTap = (e) => {
        activePointers.delete(e.pointerId);
        if (e.pointerId === tapPointerId) tapPointerId = null;
      };
      this.renderer.domElement.addEventListener('pointercancel', cancelTap);
      this.renderer.domElement.addEventListener('lostpointercapture', cancelTap);

      // 键盘快捷键（PC 端保留）
      window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

        switch (e.code) {
          case 'KeyR':
            MJM.GameState.rotationYSteps = (MJM.GameState.rotationYSteps + 1) % 4;
            this.updateGhostPlacement();
            this.ui.showToast(`🔄 已旋转：${MJM.GameState.rotationYSteps * 90}°`);
            MJM.soundEngine.playSnap();
            break;

          case 'KeyE':
            this.cyclePose();
            break;

          case 'Space':
            e.preventDefault();
            this.togglePhysicsMode();
            break;

          case 'KeyZ':
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              this.undoPlacement();
            }
            break;

          case 'Delete':
          case 'Backspace':
            this.removeSelectedOrHovered();
            break;
        }
      });
    }

    /**
     * 循环切换当前放置姿态：平放 -> 背放 -> 竖立 -> 侧立
     * @returns {void}
     */
    cyclePose() {
      const poses = ['flat', 'back', 'standing', 'side'];
      const nextIdx = (poses.indexOf(MJM.GameState.currentPose) + 1) % poses.length;
      MJM.GameState.currentPose = poses[nextIdx];
      this.ui.updatePoseUI();
      this.updateGhostPlacement();
      MJM.soundEngine.playSnap();
      const names = { flat: '平放 (Flat)', back: '背放 (Back)', standing: '竖立 (Domino)', side: '侧立 (Side)' };
      this.ui.showToast(`📐 姿态切换为：${names[MJM.GameState.currentPose] || MJM.GameState.currentPose}`);
    }

    /**
     * 根据姿态与旋转步数，精确计算牌在 3D 世界中的三维包围半尺寸 (halfX, halfY, halfZ) 与四元数
     * @param {string} pose 姿态 'flat' | 'back' | 'standing' | 'side'
     * @param {number} rotSteps 旋转步数 0~3
     * @returns {{ halfX: number, halfY: number, halfZ: number, quaternion: THREE.Quaternion }}
     */
    getTileDimensions(pose, rotSteps) {
      const W = MJM.tileFactory.sizeX; // 精确 2.4 (宽)
      const L = MJM.tileFactory.sizeY; // 精确 3.2 (长)
      const T = MJM.tileFactory.sizeZ; // 精确 1.6 (厚)

      const euler = new THREE.Euler(0, 0, 0, 'YXZ');
      let halfX, halfY, halfZ;

      const isRotated = (rotSteps || 0) % 2 === 1;

      if (pose === 'flat') {
        // 平放：字面朝上 (+Y)，背面朝下 (-Y)
        euler.x = -Math.PI / 2;
        euler.y = ((rotSteps || 0) * Math.PI) / 2;
        halfY = T / 2; // 0.8
        halfX = isRotated ? L / 2 : W / 2; // 1.6 或 1.2
        halfZ = isRotated ? W / 2 : L / 2; // 1.2 或 1.6
      } else if (pose === 'back') {
        // 背放：字面向下 (-Y)，背面朝上 (+Y)
        euler.x = Math.PI / 2;
        euler.y = ((rotSteps || 0) * Math.PI) / 2;
        halfY = T / 2; // 0.8
        halfX = isRotated ? L / 2 : W / 2; // 1.6 或 1.2
        halfZ = isRotated ? W / 2 : L / 2; // 1.2 或 1.6
      } else if (pose === 'standing') {
        // 竖立：正面朝向玩家 (+Z)，背面朝向 (-Z)
        euler.x = 0;
        euler.y = ((rotSteps || 0) * Math.PI) / 2;
        halfY = L / 2; // 1.6
        halfX = isRotated ? T / 2 : W / 2; // 0.8 或 1.2
        halfZ = isRotated ? W / 2 : T / 2; // 1.2 或 0.8
      } else if (pose === 'side') {
        // 侧立：横卧立式
        euler.z = Math.PI / 2;
        euler.y = ((rotSteps || 0) * Math.PI) / 2;
        halfY = W / 2; // 1.2
        halfX = isRotated ? L / 2 : T / 2; // 1.6 或 0.8
        halfZ = isRotated ? T / 2 : L / 2; // 0.8 或 1.6
      }

      const quaternion = new THREE.Quaternion().setFromEuler(euler);
      return { halfX, halfY, halfZ, quaternion };
    }

    /**
     * 3D AABB 碰撞检测：检查给定候选框是否与已放置的牌发生空间相交重叠
     * @param {THREE.Vector3} pos 候选中心点坐标
     * @param {{ halfX: number, halfY: number, halfZ: number }} dim 候选牌半尺寸
     * @param {Object} [ignoreTile=null] 忽略的目标牌
     * @returns {Object|null} 如果相交则返回相交的目标牌记录，否则返回 null
     */
    checkCollisionWithPlacedTiles(pos, dim, ignoreTile = null) {
      const margin = 0.01; // 允许严丝合缝紧贴，但不允许重合穿透

      for (let i = 0; i < MJM.GameState.placedTiles.length; i++) {
        const other = MJM.GameState.placedTiles[i];
        if (other === ignoreTile) continue;

        const otherDim = this.getTileDimensions(other.pose, other.rotSteps);
        const otherPos = other.mesh.position;

        const overlapX = Math.abs(pos.x - otherPos.x) < (dim.halfX + otherDim.halfX - margin);
        const overlapY = Math.abs(pos.y - otherPos.y) < (dim.halfY + otherDim.halfY - margin);
        const overlapZ = Math.abs(pos.z - otherPos.z) < (dim.halfZ + otherDim.halfZ - margin);

        if (overlapX && overlapY && overlapZ) {
          return other;
        }
      }
      return null;
    }

    /** 将候选位置逐层抬高，直到与所有已放置牌分离；每张牌最多跨过一次。 */
    resolvePlacementPosition(pos, dim) {
      pos.y = Math.max(pos.y, dim.halfY);
      for (let i = 0; i <= MJM.GameState.placedTiles.length; i++) {
        const collision = this.checkCollisionWithPlacedTiles(pos, dim);
        if (!collision) return true;
        const otherDim = this.getTileDimensions(collision.pose, collision.rotSteps);
        pos.y = collision.mesh.position.y + otherDim.halfY + dim.halfY +
          Math.max(0, MJM.GameState.heightOffset);
      }
      return false;
    }

    /**
     * 实时计算并更新半透明虚影的吸附位置（100% 物理级防穿模与无缝紧密贴合引擎）
     * @returns {void}
     */
    updateGhostPlacement() {
      if (MJM.GameState.activeTool !== 'place' || MJM.GameState.isPhysicsRunning) {
        this.ghostMesh.visible = false;
        return;
      }

      const remain = MJM.GameState.inventory[MJM.GameState.selectedTileId] || 0;
      if (remain <= 0) {
        this.ghostMesh.visible = false;
        return;
      }

      // 连点可能发生在两次渲染之间，射线检测前主动同步新牌和相机矩阵。
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);
      this.raycaster.setFromCamera(this.mouse, this.camera);

      // 收集所有可供射线检测的目标网格
      const targetMeshes = [this.table.tableMesh];
      MJM.GameState.placedTiles.forEach(t => {
        if (t.mesh && t.mesh.children) {
          targetMeshes.push(...t.mesh.children.filter(c => c.type === 'Mesh'));
        }
      });

      const intersects = this.raycaster.intersectObjects(targetMeshes, false);

      if (intersects.length > 0) {
        const hit = intersects[0];
        const hitMesh = hit.object;
        const hitPoint = hit.point;

        // 识别命中对象属于哪张牌或属于桌面
        const parentGroup = hitMesh.parent && hitMesh.parent.userData.isMahjong ? hitMesh.parent : hitMesh;

        // 获取当前准备放置的新牌尺寸与旋转
        const newDim = this.getTileDimensions(MJM.GameState.currentPose, MJM.GameState.rotationYSteps);
        this.ghostMesh.quaternion.copy(newDim.quaternion);

        let candidatePos = new THREE.Vector3();

        if (parentGroup === this.table.tableMesh) {
          // 1. 命中桌面：按 1.2 模数对齐
          const step = 1.2;
          const snapX = Math.round(hitPoint.x / step) * step;
          const snapZ = Math.round(hitPoint.z / step) * step;
          const snapY = newDim.halfY + MJM.GameState.heightOffset;
          candidatePos.set(snapX, snapY, snapZ);

        } else {
          // 2. 命中某张具体的麻将牌：基于碰撞法向精确计算 6 面无缝紧贴位置
          const targetRecord = MJM.GameState.placedTiles.find(t => t.mesh === parentGroup);
          const targetPose = targetRecord ? targetRecord.pose : 'flat';
          const targetRot = targetRecord && targetRecord.rotSteps !== undefined ? targetRecord.rotSteps : 0;
          const targetDim = this.getTileDimensions(targetPose, targetRot);
          const targetPos = parentGroup.position;

          // 将击中点的局部法线转换到世界坐标系
          const hitNormal = hit.face.normal.clone().applyQuaternion(parentGroup.quaternion);
          const absNx = Math.abs(hitNormal.x);
          const absNy = Math.abs(hitNormal.y);
          const absNz = Math.abs(hitNormal.z);

          if (absNy >= absNx && absNy >= absNz) {
            // A. 命中顶面或底面
            if (hitNormal.y > 0) {
              // 顶面堆叠：新牌底面严格贴在目标牌顶面
              candidatePos.y = targetPos.y + targetDim.halfY + newDim.halfY + MJM.GameState.heightOffset;
              
              // X 和 Z 吸附到目标中心或错半格错缝（长城/金字塔）
              let snapX = targetPos.x;
              let snapZ = targetPos.z;
              const diffX = hitPoint.x - targetPos.x;
              const diffZ = hitPoint.z - targetPos.z;

              if (Math.abs(diffX) > targetDim.halfX * 0.4) {
                snapX += Math.sign(diffX) * (targetDim.halfX * 0.5);
              }
              if (Math.abs(diffZ) > targetDim.halfZ * 0.4) {
                snapZ += Math.sign(diffZ) * (targetDim.halfZ * 0.5);
              }
              candidatePos.x = snapX;
              candidatePos.z = snapZ;
            } else {
              // 底面下方（如有悬空结构）
              candidatePos.y = Math.max(newDim.halfY, targetPos.y - targetDim.halfY - newDim.halfY);
              candidatePos.x = targetPos.x;
              candidatePos.z = targetPos.z;
            }
          } else if (absNx > absNz) {
            // B. 命中左右侧面（X 轴侧向紧密贴合）
            const dirX = Math.sign(hitNormal.x) || (hitPoint.x >= targetPos.x ? 1 : -1);
            candidatePos.x = targetPos.x + dirX * (targetDim.halfX + newDim.halfX);
            candidatePos.z = targetPos.z;

            // 高度：若目标牌底面贴地，新牌底面也稳稳贴地；若目标牌悬空，则底面对齐
            if (targetPos.y - targetDim.halfY <= 0.05) {
              candidatePos.y = newDim.halfY + MJM.GameState.heightOffset;
            } else {
              candidatePos.y = (targetPos.y - targetDim.halfY) + newDim.halfY + MJM.GameState.heightOffset;
            }
          } else {
            // C. 命中前后侧面（Z 轴前后紧密贴合，如多米诺骨牌排队）
            const dirZ = Math.sign(hitNormal.z) || (hitPoint.z >= targetPos.z ? 1 : -1);
            candidatePos.z = targetPos.z + dirZ * (targetDim.halfZ + newDim.halfZ);
            candidatePos.x = targetPos.x;

            if (targetPos.y - targetDim.halfY <= 0.05) {
              candidatePos.y = newDim.halfY + MJM.GameState.heightOffset;
            } else {
              candidatePos.y = (targetPos.y - targetDim.halfY) + newDim.halfY + MJM.GameState.heightOffset;
            }
          }

        }

        if (!this.resolvePlacementPosition(candidatePos, newDim)) {
          this.ghostMesh.visible = false;
          return;
        }

        this.ghostMesh.position.copy(candidatePos);
        this.ghostMesh.visible = true;
      } else {
        this.ghostMesh.visible = false;
      }
    }

    /**
     * 处理画布点击事件
     * @returns {void}
     */
    handleCanvasClick() {
      if (MJM.GameState.activeTool === 'shoot') {
        if (!MJM.GameState.isPhysicsRunning) {
          this.togglePhysicsMode();
        }
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const dir = this.raycaster.ray.direction.clone();
        this.physics.shootProjectile(this.scene, this.camera.position, dir);
        this.ui.showToast('🎯 发射重球撞击！');
        return;
      }

      if (MJM.GameState.activeTool === 'explode') {
        if (!MJM.GameState.isPhysicsRunning) {
          this.togglePhysicsMode();
        }
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const allMeshes = [this.table.tableMesh];
        MJM.GameState.placedTiles.forEach(t => {
          if (t.mesh && t.mesh.children) allMeshes.push(...t.mesh.children.filter(c => c.type === 'Mesh'));
        });
        const intersects = this.raycaster.intersectObjects(allMeshes, false);
        if (intersects.length > 0) {
          this.physics.triggerExplosion(this.scene, intersects[0].point, MJM.GameState.placedTiles);
          this.ui.showToast('💥 冲击波爆发！');
        }
        return;
      }

      if (MJM.GameState.isPhysicsRunning) {
        this.pushDominoTile();
        return;
      }

      if (this.ghostMesh.visible) {
        this.placeTileAtGhost();
      }
    }

    /**
     * 在当前虚影位置正式放置一张麻将牌（放置后当前牌用尽则自动顺延选定下一张牌）
     * @returns {void}
     */
    placeTileAtGhost() {
      if (MJM.GameState.activeTool !== 'place' || MJM.GameState.isPhysicsRunning ||
          !this.ghostMesh.visible) return;
      const tileId = MJM.GameState.selectedTileId;
      const remain = MJM.GameState.inventory[tileId] || 0;
      if (remain <= 0) {
        this.ui.showToast('⚠️ 当前牌型库存已用尽！请从托盘选择其他牌');
        return;
      }

      // 提交时再次校验，避免过期预览位置直接写入场景和物理世界。
      const dim = this.getTileDimensions(MJM.GameState.currentPose, MJM.GameState.rotationYSteps);
      const position = this.ghostMesh.position.clone();
      if (!this.resolvePlacementPosition(position, dim)) return;

      const currentTheme = MJM.GameState.currentTheme || MJM.tileFactory.currentTheme || 'green';
      const mesh = MJM.tileFactory.createTileMesh(tileId, currentTheme);
      mesh.position.copy(position);
      mesh.quaternion.copy(dim.quaternion);
      this.scene.add(mesh);

      const body = this.physics.createTileBody(
        mesh.position.x,
        mesh.position.y,
        mesh.position.z,
        mesh.quaternion,
        MJM.tileFactory.sizeX / 2,
        MJM.tileFactory.sizeY / 2,
        MJM.tileFactory.sizeZ / 2
      );

      const tileRecord = {
        id: 'tile_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        tileId: tileId,
        theme: currentTheme,
        mesh: mesh,
        body: body,
        pose: MJM.GameState.currentPose,
        rotSteps: MJM.GameState.rotationYSteps
      };

      mesh.userData.placedId = tileRecord.id;
      MJM.GameState.placedTiles.push(tileRecord);

      MJM.GameState.inventory[tileId]--;
      this.ui.updateInventoryUI();

      MJM.GameState.undoStack.push({ type: 'place', tile: tileRecord });
      MJM.soundEngine.playClack(0.85);

      // 核心优化：若当前牌型用尽（库存为 0），自动顺延选中下一张有库存的牌
      if (MJM.GameState.inventory[tileId] <= 0) {
        this.ui.autoSelectNextAvailableTile(tileId);
      }

      this.updateGhostPlacement();
    }

    /**
     * 撤销上一次放置操作
     * @returns {void}
     */
    undoPlacement() {
      if (MJM.GameState.undoStack.length === 0) {
        this.ui.showToast('ℹ️ 没有可以撤销的操作');
        return;
      }

      const action = MJM.GameState.undoStack.pop();
      if (action.type === 'place') {
        const tile = action.tile;
        this.removeTileRecord(tile);
        this.ui.showToast('↩ 已撤销放置');
        MJM.soundEngine.playSnap();
      }
    }

    /**
     * 移除并回收指定的麻将牌
     * @param {Object} tileRecord 麻将记录
     * @returns {void}
     */
    removeTileRecord(tileRecord) {
      const idx = MJM.GameState.placedTiles.indexOf(tileRecord);
      if (idx !== -1) {
        MJM.GameState.placedTiles.splice(idx, 1);
      }

      this.scene.remove(tileRecord.mesh);
      this.physics.removeBody(tileRecord.body);

      const maxCap = (MJM.TILE_DEFINITIONS.find(t => t.id === tileRecord.tileId)?.baseCount || 4) * MJM.GameState.deckCount;
      MJM.GameState.inventory[tileRecord.tileId] = Math.min(
        maxCap,
        (MJM.GameState.inventory[tileRecord.tileId] || 0) + 1
      );
      this.ui.updateInventoryUI();
      this.updateGhostPlacement();
    }

    /**
     * 删除当前悬停或选中的麻将牌
     * @returns {void}
     */
    removeSelectedOrHovered() {
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const targetMeshes = [];
      MJM.GameState.placedTiles.forEach(t => {
        if (t.mesh && t.mesh.children) targetMeshes.push(...t.mesh.children.filter(c => c.type === 'Mesh'));
      });

      const intersects = this.raycaster.intersectObjects(targetMeshes, false);

      if (intersects.length > 0) {
        const hitMesh = intersects[0].object;
        const parentGroup = hitMesh.parent;
        const tile = MJM.GameState.placedTiles.find(t => t.mesh === parentGroup);
        if (tile) {
          this.removeTileRecord(tile);
          this.ui.showToast(`🗑️ 已回收 1 张【${this.ui.getTileName(tile.tileId)}】`);
          MJM.soundEngine.playSnap();
        }
      }
    }

    /**
     * 切换搭建模式与真实物理模式
     * @returns {void}
     */
    togglePhysicsMode() {
      MJM.GameState.isPhysicsRunning = !MJM.GameState.isPhysicsRunning;
      const btnToggle = document.getElementById('btn-mode-toggle');
      const modeIcon = document.getElementById('mode-icon');
      const modeText = document.getElementById('mode-text');
      const physStatus = document.getElementById('phys-status-text');

      if (MJM.GameState.isPhysicsRunning) {
        if (btnToggle) btnToggle.classList.add('btn-physics-active');
        if (modeIcon) modeIcon.textContent = '💥';
        if (modeText) modeText.textContent = '真实物理 (模拟中)';
        if (physStatus) {
          physStatus.textContent = '🟢 自由重力 & 碰撞';
          physStatus.style.color = '#f59e0b';
        }
        this.ghostMesh.visible = false;

        // 核心增强：若场景中有牌，自动捕获推倒前状态快照并激活复位按钮
        if (MJM.GameState.placedTiles.length > 0) {
          try {
            const preSnap = MJM.snapshotManager.captureCurrent('物理模拟前现场');
            MJM.snapshotManager.setPrePhysicsSnapshot(preSnap);
            this.ui.updateResetButtonVisibility(true);
          } catch (e) {
            console.warn('自动快照记录异常:', e);
          }
        }

        this.physics.setAllTilesDynamic(MJM.GameState.placedTiles, true);
        this.ui.showToast('💥 物理引擎已激活！已自动暂存现场，随时可【⏪ 复位】');
        MJM.soundEngine.playClack(1.0);
      } else {
        if (btnToggle) btnToggle.classList.remove('btn-physics-active');
        if (modeIcon) modeIcon.textContent = '🧱';
        if (modeText) modeText.textContent = '搭建模式 (已锁定)';
        if (physStatus) {
          physStatus.textContent = '静止搭建 (零重力)';
          physStatus.style.color = '#38bdf8';
        }
        this.physics.setAllTilesDynamic(MJM.GameState.placedTiles, false);
        this.ui.showToast('🧱 已锁定物理，进入精准搭建模式');
        this.updateGhostPlacement();
      }
    }

    /**
     * 将当前桌面场景一键复原至物理模拟前自动拍摄的快照状态
     * @returns {void}
     */
    resetToPrePhysics() {
      const preSnap = MJM.snapshotManager.getPrePhysicsSnapshot();
      if (!preSnap) {
        this.ui.showToast('ℹ️ 暂无可复位的搭建现场');
        return;
      }

      try {
        MJM.snapshotManager.restore(preSnap, this);
        // 复原后保持 prePhysicsSnapshot 仍可用，方便再次推倒并再次复位
        this.ui.updateResetButtonVisibility(true);
        this.ui.showToast('⏪ 已完美复原至推倒前的搭建状态！');
      } catch (err) {
        this.ui.showToast(`⚠️ 复位失败：${err.message}`);
      }
    }

    /**
     * 物理模式下推倒点击的多米诺牌
     * @private
     * @returns {void}
     */
    pushDominoTile() {
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const targetMeshes = [];
      MJM.GameState.placedTiles.forEach(t => {
        if (t.mesh && t.mesh.children) targetMeshes.push(...t.mesh.children.filter(c => c.type === 'Mesh'));
      });

      const intersects = this.raycaster.intersectObjects(targetMeshes, false);

      if (intersects.length > 0) {
        const hitMesh = intersects[0].object;
        const parentGroup = hitMesh.parent;
        const tile = MJM.GameState.placedTiles.find(t => t.mesh === parentGroup);
        if (tile) {
          this.physics.pushTile(tile);
          this.ui.showToast('👉 推倒多米诺！');
        }
      }
    }

    /**
     * 清空桌面所有麻将与投球等残留物并全部回收
     * @param {boolean} [silent=false] 是否静默清空（不弹出清空Toast提示）
     * @returns {void}
     * @throws {never} 内部保证不抛出未捕获异常
     */
    clearAllTiles(silent = false) {
      const hasTiles = MJM.GameState.placedTiles.length > 0;
      const hasProjectiles = this.physics.projectiles.length > 0;

      if (!hasTiles && !hasProjectiles) {
        if (!silent) {
          this.ui.showToast('桌面已经是空的啦');
        }
        return;
      }

      this.physics.clearProjectiles(this.scene);

      // 清除复位按钮与临时快照
      this.ui.updateResetButtonVisibility(false);
      MJM.snapshotManager.setPrePhysicsSnapshot(null);

      if (hasTiles) {
        MJM.GameState.placedTiles.forEach(t => {
          this.scene.remove(t.mesh);
          this.physics.removeBody(t.body);
        });

        MJM.GameState.placedTiles = [];
        MJM.GameState.undoStack = [];
        MJM.GameState.heightOffset = 0;

        MJM.initInventoryWithDeck(MJM.GameState.deckCount);

        if (MJM.GameState.isPhysicsRunning) {
          this.togglePhysicsMode();
        }

        this.ui.updateInventoryUI();
        this.updateGhostPlacement();
        MJM.soundEngine.playSnap();
        if (!silent) {
          this.ui.showToast(`🧹 已清空桌面，${136 * MJM.GameState.deckCount} 张麻将全部归位`);
        }
      } else {
        if (MJM.GameState.isPhysicsRunning) {
          this.togglePhysicsMode();
        }
        MJM.soundEngine.playSnap();
        if (!silent) {
          this.ui.showToast('🧹 已清除桌面所有投球与残留物');
        }
      }
    }

    /**
     * 载入预设经典图纸并在桌面上自动搭建
     * @param {string} bpKey 图纸标识 ('mahjong_wall' | 'pyramid' | 'domino' | 'bridge' | 'pagoda')
     * @returns {void}
     * @throws {never} 内部捕获异常并给出友好提示
     */
    loadBlueprint(bpKey) {
      this.clearAllTiles(true);

      const defaultTheme = MJM.GameState.currentTheme || MJM.tileFactory.currentTheme || 'green';
      const spawnDirect = (tileId, x, y, z, pose, rotYSteps = 0, theme = defaultTheme) => {
        const activeTheme = theme || defaultTheme;
        const mesh = MJM.tileFactory.createTileMesh(tileId, activeTheme);

        const euler = new THREE.Euler(0, 0, 0, 'YXZ');
        if (pose === 'flat') {
          euler.x = -Math.PI / 2;
          euler.y = (rotYSteps * Math.PI) / 2;
        } else if (pose === 'back') {
          euler.x = Math.PI / 2;
          euler.y = (rotYSteps * Math.PI) / 2;
        } else if (pose === 'standing') {
          euler.x = 0;
          euler.y = (rotYSteps * Math.PI) / 2;
        } else if (pose === 'side') {
          euler.z = Math.PI / 2;
          euler.y = (rotYSteps * Math.PI) / 2;
        }

        mesh.position.set(x, y, z);
        mesh.quaternion.setFromEuler(euler);
        this.scene.add(mesh);

        const body = this.physics.createTileBody(
          x, y, z, mesh.quaternion,
          MJM.tileFactory.sizeX / 2,
          MJM.tileFactory.sizeY / 2,
          MJM.tileFactory.sizeZ / 2
        );

        const tileRecord = {
          id: 'tile_' + Date.now() + '_' + Math.floor(Math.random() * 100000),
          tileId: tileId,
          theme: activeTheme,
          mesh: mesh,
          body: body,
          pose: pose,
          rotSteps: rotYSteps
        };

        mesh.userData.placedId = tileRecord.id;
        MJM.GameState.placedTiles.push(tileRecord);

        const maxCap = (MJM.TILE_DEFINITIONS.find(t => t.id === tileId)?.baseCount || 4) * MJM.GameState.deckCount;
        MJM.GameState.inventory[tileId] = Math.max(0, (MJM.GameState.inventory[tileId] || maxCap) - 1);
        this.ui.updateInventoryUI();
      };

      const bpFunc = MJM.BLUEPRINTS[bpKey];
      if (bpFunc) {
        bpFunc(spawnDirect);
        try {
          const preSnap = MJM.snapshotManager.captureCurrent('图纸现场');
          MJM.snapshotManager.setPrePhysicsSnapshot(preSnap);
          this.ui.updateResetButtonVisibility(true);
        } catch (e) {
          console.warn('保存图纸现场快照失败:', e);
        }
        this.updateGhostPlacement();
        MJM.soundEngine.playSnap();
        this.ui.showToast(`📋 已载入经典图纸！随时点击【💥 真实物理】体验推倒`);
      }
    }

    /**
     * 初始化界面顶部与侧边按钮事件绑定
     * @private
     * @returns {void}
     */
    initControlButtons() {
      document.getElementById('btn-mode-toggle')?.addEventListener('click', () => this.togglePhysicsMode());

      const btnShoot = document.getElementById('btn-shoot-tool');
      const crosshair = document.getElementById('crosshair');
      btnShoot?.addEventListener('click', () => {
        if (MJM.GameState.activeTool === 'shoot') {
          MJM.GameState.activeTool = 'place';
          btnShoot.classList.remove('btn-primary');
          if (crosshair) crosshair.style.display = 'none';
          this.ui.showToast('已退出投球模式');
        } else {
          MJM.GameState.activeTool = 'shoot';
          btnShoot.classList.add('btn-primary');
          document.getElementById('btn-explode-tool')?.classList.remove('btn-primary');
          if (crosshair) crosshair.style.display = 'block';
          this.ui.showToast('🎯 投球模式已开启！点击桌面任意位置发射');
        }
        this.updateGhostPlacement();
      });

      const btnExplode = document.getElementById('btn-explode-tool');
      btnExplode?.addEventListener('click', () => {
        if (MJM.GameState.activeTool === 'explode') {
          MJM.GameState.activeTool = 'place';
          btnExplode.classList.remove('btn-primary');
          this.ui.showToast('已退出震荡模式');
        } else {
          MJM.GameState.activeTool = 'explode';
          btnExplode.classList.add('btn-primary');
          btnShoot?.classList.remove('btn-primary');
          if (crosshair) crosshair.style.display = 'none';
          this.ui.showToast('💥 震荡模式已开启！点击桌面引爆冲击波');
        }
        this.updateGhostPlacement();
      });

      document.getElementById('btn-shake')?.addEventListener('click', () => {
        if (!MJM.GameState.isPhysicsRunning) this.togglePhysicsMode();
        this.physics.shake(MJM.GameState.placedTiles);
        this.ui.showToast('⚡ 桌面发生微震！');
      });

      document.getElementById('btn-undo')?.addEventListener('click', () => this.undoPlacement());
      document.getElementById('btn-clear')?.addEventListener('click', () => this.clearAllTiles());

      // 预设视角切换
      document.getElementById('cam-iso')?.addEventListener('click', () => {
        this.table.setCameraIsometric();
        MJM.soundEngine.playSnap();
      });
      document.getElementById('cam-top')?.addEventListener('click', () => {
        this.table.setCameraTop();
        MJM.soundEngine.playSnap();
      });
      document.getElementById('cam-front')?.addEventListener('click', () => {
        this.table.setCameraFront();
        MJM.soundEngine.playSnap();
      });

      // 材质主题切换与按钮高亮同步
      const updateThemeActiveBtn = (activeId) => {
        document.querySelectorAll('.theme-btn').forEach(btn => {
          if (btn.id === activeId) {
            btn.classList.add('active');
          } else {
            btn.classList.remove('active');
          }
        });
      };

      document.getElementById('btn-theme-green')?.addEventListener('click', () => {
        MJM.tileFactory.updateTheme('green');
        MJM.GameState.currentTheme = 'green';
        updateThemeActiveBtn('btn-theme-green');
        MJM.tileFactory.updateGhostTheme(this.ghostMesh, 'green');
        this.updateGhostPlacement();
        this.ui.showToast('🎨 放置样式已选定为【经典翡翠绿】（接下来搭建将使用此样式）');
        MJM.soundEngine.playSnap();
      });
      document.getElementById('btn-theme-blue')?.addEventListener('click', () => {
        MJM.tileFactory.updateTheme('blue');
        MJM.GameState.currentTheme = 'blue';
        updateThemeActiveBtn('btn-theme-blue');
        MJM.tileFactory.updateGhostTheme(this.ghostMesh, 'blue');
        this.updateGhostPlacement();
        this.ui.showToast('🎨 放置样式已选定为【经典宝石蓝】（接下来搭建将使用此样式）');
        MJM.soundEngine.playSnap();
      });
      document.getElementById('btn-theme-gold')?.addEventListener('click', () => {
        MJM.tileFactory.updateTheme('gold');
        MJM.GameState.currentTheme = 'gold';
        updateThemeActiveBtn('btn-theme-gold');
        MJM.tileFactory.updateGhostTheme(this.ghostMesh, 'gold');
        this.updateGhostPlacement();
        this.ui.showToast('🎨 放置样式已选定为【金黄蜜蜡】（接下来搭建将使用此样式）');
        MJM.soundEngine.playSnap();
      });
      document.getElementById('btn-theme-transparent')?.addEventListener('click', () => {
        MJM.tileFactory.updateTheme('transparent');
        MJM.GameState.currentTheme = 'transparent';
        updateThemeActiveBtn('btn-theme-transparent');
        MJM.tileFactory.updateGhostTheme(this.ghostMesh, 'transparent');
        this.updateGhostPlacement();
        this.ui.showToast('✨ 放置样式已选定为【水晶玻璃】（接下来搭建将使用此样式）');
        MJM.soundEngine.playSnap();
      });

      // ==========================================
      // 移动端专属悬浮快捷触控动作栏事件绑定
      // ==========================================
      const btnMobPlace = document.getElementById('m-btn-place');
      btnMobPlace?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.ui.isDockExpanded()) {
          this.ui.collapseDock();
        }
        // 若虚影尚未激活，则默认以视口准心中心吸附检测
        if (!this.ghostMesh.visible) {
          this.mouse.set(0, 0);
          this.updateGhostPlacement();
        }
        if (this.ghostMesh.visible) {
          this.placeTileAtGhost();
        } else {
          this.ui.showToast('💡 请转动视角对准桌面或麻将后再放置');
        }
      });

      document.getElementById('m-btn-rotate')?.addEventListener('click', (e) => {
        e.stopPropagation();
        MJM.GameState.rotationYSteps = (MJM.GameState.rotationYSteps + 1) % 4;
        this.updateGhostPlacement();
        this.ui.showToast(`🔄 已旋转：${MJM.GameState.rotationYSteps * 90}°`);
        MJM.soundEngine.playSnap();
      });

      document.getElementById('m-btn-pose')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cyclePose();
      });

      document.getElementById('m-btn-height-up')?.addEventListener('click', (e) => {
        e.stopPropagation();
        MJM.GameState.heightOffset = Math.min(20, MJM.GameState.heightOffset + 0.4);
        this.updateGhostPlacement();
        this.ui.showToast(`📏 悬浮高度: +${MJM.GameState.heightOffset.toFixed(1)}`);
        MJM.soundEngine.playSnap();
      });

      document.getElementById('m-btn-height-down')?.addEventListener('click', (e) => {
        e.stopPropagation();
        MJM.GameState.heightOffset = Math.max(0, MJM.GameState.heightOffset - 0.4);
        this.updateGhostPlacement();
        this.ui.showToast(`📏 悬浮高度: +${MJM.GameState.heightOffset.toFixed(1)}`);
        MJM.soundEngine.playSnap();
      });

      document.getElementById('m-btn-undo')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.undoPlacement();
      });

      document.getElementById('btn-mobile-shake')?.addEventListener('click', () => {
        if (!MJM.GameState.isPhysicsRunning) this.togglePhysicsMode();
        this.physics.shake(MJM.GameState.placedTiles);
        this.ui.showToast('⚡ 桌面发生微震！');
      });

      document.getElementById('btn-mobile-clear')?.addEventListener('click', () => {
        this.clearAllTiles();
        this.ui.closeAllDrawers();
      });
    }

    /**
     * 根据场景中每张牌各自保存的独立样式 (theme) 刷新其材质
     * @returns {void}
     */
    refreshAllPlacedTileMaterials() {
      MJM.GameState.placedTiles.forEach(t => {
        if (t.mesh && t.mesh.userData) {
          const theme = t.theme || t.mesh.userData.theme || 'green';
          MJM.tileFactory.applyThemeToTile(t.mesh, theme);
        }
      });
    }

    /**
     * 窗口大小自适应
     * @private
     * @returns {void}
     */
    onWindowResize() {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.width, this.height);
    }

    /**
     * 帧渲染循环
     * @private
     * @returns {void}
     */
    animate() {
      requestAnimationFrame(this.animate);
      this.controls.update();
      const physicsDelta = Math.min(
        this.physicsClock.getDelta(),
        MJM.TILE_PHYSICS.maxFrameDelta
      );

      if (MJM.GameState.isPhysicsRunning || this.physics.projectiles.length > 0) {
        this.physics.step(this.scene, MJM.GameState.placedTiles, physicsDelta);
      }

      this.renderer.render(this.scene, this.camera);
    }
  }

  // 挂载到全局命名空间
  MJM.GameApp = GameApp;

  // 页面加载完成后启动应用
  window.addEventListener('DOMContentLoaded', () => {
    window.gameApp = new GameApp();
  });

})(window.MJM);
