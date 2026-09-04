/**
 * @file Cannon.js 刚体动力学物理世界管理器模块 (支持本地 file:// 双击免服务器运行)
 * @description 管理刚体物理模拟、搭建锁定与重力自由落体切换、推倒多米诺、投球冲量与震荡引爆
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class PhysicsManager {
    /**
     * 初始化物理世界环境与接触材质
     * @throws {never} 内部初始化不抛出未捕获异常
     */
    constructor() {
      this.config = MJM.TILE_PHYSICS;
      this.renderToPhysicsLength = value => value / this.config.renderUnitsPerDecimeter;
      this.physicsToRenderLength = value => value * this.config.renderUnitsPerDecimeter;

      /** @type {CANNON.World} */
      this.world = new CANNON.World();
      this.world.gravity.set(0, -this.config.gravityDmPerSec2, 0);
      this.world.broadphase = new CANNON.SAPBroadphase(this.world);
      this.world.solver.iterations = 20; // 提高求解器迭代精度
      this.world.solver.tolerance = 1e-7;
      // 禁用 Cannon 的逐刚体自动休眠。麻将由 TilePhysicsSystem 按接触岛整体休眠，
      // 避免同一牌堆中一部分牌先变成“无限质量”后把其余牌挤移。
      this.world.allowSleep = false;
      this.accumulator = 0;

      /** @type {CANNON.Material} 桌面材质 */
      this.matGround = new CANNON.Material('felt-ground');

      // 地面静态刚体
      const groundBody = new CANNON.Body({
        mass: 0,
        material: this.matGround
      });
      groundBody.addShape(new CANNON.Plane());
      groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
      this.world.addBody(groundBody);
      this.groundBody = groundBody;

      this.tilePhysics = new MJM.TilePhysicsSystem(this.world, this.matGround, {
        renderToPhysicsLength: this.renderToPhysicsLength,
        physicsToRenderLength: this.physicsToRenderLength
      });
      // 兼容尚未拆分的小球工具；牌的材质和参数由 TilePhysicsSystem 独立管理。
      this.matMahjong = this.tilePhysics.material;

      /** @type {Array<{mesh: THREE.Mesh, body: CANNON.Body, birthTime: number}>} 投射物队列 */
      this.projectiles = [];
    }

    /**
     * 为一张麻将牌创建刚体并加入物理世界
     * @param {number} x X 坐标
     * @param {number} y Y 坐标
     * @param {number} z Z 坐标
     * @param {THREE.Quaternion} quaternion 旋转四元数
     * @param {number} halfX X半长
     * @param {number} halfY Y半长
     * @param {number} halfZ Z半长
     * @returns {CANNON.Body} Cannon 刚体对象
     * @throws {never} 内部捕获异常并安全返回
     */
    createTileBody(x, y, z, quaternion, halfX, halfY, halfZ) {
      return this.tilePhysics.createBody(x, y, z, quaternion, halfX, halfY, halfZ);
    }

    /**
     * 移除并从物理世界注销刚体
     * @param {CANNON.Body} body 要移除的刚体
     * @returns {void}
     * @throws {never} 安全检查防崩溃
     */
    removeBody(body) {
      if (body) {
        this.world.removeBody(body);
      }
    }

    /**
     * 切换所有已放置牌的物理模拟状态（搭建静态锁定 ↔ 真实动力学重力）
     * @param {Array<Object>} placedTiles 已放置牌对象列表
     * @param {boolean} isDynamic 是否开启自由重力模拟
     * @returns {void}
     * @throws {never} 内部安全循环
     */
    setAllTilesDynamic(placedTiles, isDynamic) {
      this.accumulator = 0;
      this.tilePhysics.setAllDynamic(placedTiles, isDynamic);
    }

    /**
     * 对指定的骨牌施加前向冲量推倒多米诺
     * @param {Object} tileRecord 麻将记录
     * @returns {void}
     */
    pushTile(tileRecord) {
      this.tilePhysics.pushTile(tileRecord);
    }

    /**
     * 发射保龄球/金属重球高速撞击建筑
     * @param {THREE.Scene} scene 场景对象
     * @param {THREE.Vector3} origin 发射起点 (摄像机位置)
     * @param {THREE.Vector3} dir 发射方向单位向量
     * @returns {void}
     * @throws {never} 内部计算冲量并加入物理模拟队列
     */
    shootProjectile(scene, origin, dir) {
      MJM.soundEngine.playShoot();

      const sphereGeo = new THREE.SphereGeometry(1.6, 32, 32);
      const sphereMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.85,
        roughness: 0.15
      });
      const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
      sphereMesh.position.copy(origin);
      sphereMesh.castShadow = true;
      scene.add(sphereMesh);

      const sphereBody = new CANNON.Body({
        mass: this.config.massKg * 14,
        material: this.matMahjong,
        shape: new CANNON.Sphere(this.renderToPhysicsLength(1.6)),
        linearDamping: 0.05,
        angularDamping: 0.05
      });

      sphereBody.position.set(
        this.renderToPhysicsLength(origin.x),
        this.renderToPhysicsLength(origin.y),
        this.renderToPhysicsLength(origin.z)
      );
      const velocity = dir.clone().multiplyScalar(this.renderToPhysicsLength(58));
      sphereBody.velocity.set(velocity.x, velocity.y, velocity.z);

      this.world.addBody(sphereBody);

      this.projectiles.push({
        mesh: sphereMesh,
        body: sphereBody,
        birthTime: Date.now()
      });
    }

    /**
     * 在指定坐标引爆冲击波
     * @param {THREE.Scene} scene 场景对象
     * @param {THREE.Vector3} pt 爆炸中心点坐标
     * @param {Array<Object>} placedTiles 麻将记录列表
     * @returns {void}
     * @throws {never} 内部计算冲量并安全施加，不抛出异常
     */
    triggerExplosion(scene, pt, placedTiles) {
      MJM.soundEngine.playExplosion();

      const physicsPt = new CANNON.Vec3(
        this.renderToPhysicsLength(pt.x),
        this.renderToPhysicsLength(pt.y),
        this.renderToPhysicsLength(pt.z)
      );
      const radius = this.renderToPhysicsLength(22);

      placedTiles.forEach(t => {
        const bPos = t.body.position;
        const dx = bPos.x - physicsPt.x;
        const dy = bPos.y - physicsPt.y;
        const dz = bPos.z - physicsPt.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.01;

        if (dist < radius) {
          const factor = Math.max(0, 1 - dist / radius);
          const deltaVelocity = factor * this.renderToPhysicsLength(35);
          const upwardDeltaVelocity = factor * this.renderToPhysicsLength(15);
          const impulse = new CANNON.Vec3(
            (dx / dist) * deltaVelocity * t.body.mass,
            Math.max((dy / dist) * deltaVelocity, upwardDeltaVelocity) * t.body.mass,
            (dz / dist) * deltaVelocity * t.body.mass
          );
          this.tilePhysics.resetBodySettlement(t.body);
          t.body.applyImpulse(impulse, new CANNON.Vec3(0, 0, 0));
          t.body.wakeUp();
        }
      });

      // 爆炸视觉光环动画
      const flashGeo = new THREE.RingGeometry(0.2, 6, 32);
      const flashMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8
      });
      const flashMesh = new THREE.Mesh(flashGeo, flashMat);
      flashMesh.rotation.x = -Math.PI / 2;
      flashMesh.position.set(pt.x, 0.05, pt.z);
      scene.add(flashMesh);

      let op = 0.8;
      const fadeTimer = setInterval(() => {
        op -= 0.1;
        flashMesh.scale.multiplyScalar(1.15);
        flashMat.opacity = op;
        if (op <= 0) {
          clearInterval(fadeTimer);
          scene.remove(flashMesh);
        }
      }, 30);
    }

    /**
     * 桌面微震动
     * @param {Array<Object>} placedTiles 麻将记录列表
     * @returns {void}
     */
    shake(placedTiles) {
      placedTiles.forEach(t => {
        const rx = this.renderToPhysicsLength((Math.random() - 0.5) * 4);
        const ry = this.renderToPhysicsLength(4 + Math.random() * 3);
        const rz = this.renderToPhysicsLength((Math.random() - 0.5) * 4);
        this.tilePhysics.resetBodySettlement(t.body);
        t.body.applyImpulse(
          new CANNON.Vec3(rx * t.body.mass, ry * t.body.mass, rz * t.body.mass),
          new CANNON.Vec3(0, 0, 0)
        );
        t.body.wakeUp();
      });
      MJM.soundEngine.playClack(1.0, 0.7);
    }

    /**
     * 步进物理世界并同步 Mesh 变换
     * @param {THREE.Scene} scene 场景对象
     * @param {Array<Object>} placedTiles 麻将记录列表
     * @returns {void}
     */
    step(scene, placedTiles, deltaSeconds) {
      const safeDelta = Math.min(
        Math.max(Number.isFinite(deltaSeconds) ? deltaSeconds : this.config.fixedTimeStep, 0),
        this.config.maxFrameDelta
      );
      this.accumulator += safeDelta;
      let subSteps = 0;
      while (
        this.accumulator + 1e-10 >= this.config.fixedTimeStep &&
        subSteps < this.config.maxSubSteps
      ) {
        this.world.step(this.config.fixedTimeStep);
        // 每个物理子步都检查接触拓扑；不能只观察渲染帧的最后一个子步。
        this.tilePhysics.stabilizeBodies(placedTiles);
        this.accumulator -= this.config.fixedTimeStep;
        subSteps++;
      }

      if (subSteps === this.config.maxSubSteps && this.accumulator >= this.config.fixedTimeStep) {
        this.accumulator %= this.config.fixedTimeStep;
      }

      this.tilePhysics.syncMeshes(placedTiles);

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.mesh.position.set(
          this.physicsToRenderLength(p.body.position.x),
          this.physicsToRenderLength(p.body.position.y),
          this.physicsToRenderLength(p.body.position.z)
        );
        p.mesh.quaternion.copy(p.body.quaternion);

        if (Date.now() - p.birthTime > 15000 || p.body.position.y < this.renderToPhysicsLength(-20)) {
          scene.remove(p.mesh);
          if (p.mesh.geometry) p.mesh.geometry.dispose();
          if (p.mesh.material) p.mesh.material.dispose();
          this.world.removeBody(p.body);
          this.projectiles.splice(i, 1);
        }
      }
    }

    /**
     * 清除所有投射物并释放几何与材质资源
     * @param {THREE.Scene} scene 场景对象
     * @returns {void}
     */
    clearProjectiles(scene) {
      this.projectiles.forEach(p => {
        scene.remove(p.mesh);
        if (p.mesh.geometry) p.mesh.geometry.dispose();
        if (p.mesh.material) p.mesh.material.dispose();
        this.world.removeBody(p.body);
      });
      this.projectiles = [];
    }
  }

  // 挂载到全局命名空间
  MJM.PhysicsManager = PhysicsManager;

})(window.MJM);
