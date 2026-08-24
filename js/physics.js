/**
 * @file Cannon.js 刚体动力学物理世界管理器模块 (支持本地 file:// 双击免服务器运行)
 * @description 管理刚体物理模拟、搭建锁定与重力自由落体切换、推倒多米诺、投球冲量与震荡引爆
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class PhysicsManager {
    /**
     * 初始化物理世界环境与接触材质
     */
    constructor() {
      /** @type {CANNON.World} */
      this.world = new CANNON.World();
      this.world.gravity.set(0, -32, 0);
      this.world.broadphase = new CANNON.NaiveBroadphase();
      this.world.solver.iterations = 16;

      /** @type {CANNON.Material} 麻将材质 */
      this.matMahjong = new CANNON.Material('mahjong');
      /** @type {CANNON.Material} 桌面材质 */
      this.matGround = new CANNON.Material('ground');

      // 碰撞物理参数配置
      const contactMat = new CANNON.ContactMaterial(this.matMahjong, this.matMahjong, {
        friction: 0.65,
        restitution: 0.18
      });
      const groundContactMat = new CANNON.ContactMaterial(this.matGround, this.matMahjong, {
        friction: 0.75,
        restitution: 0.12
      });

      this.world.addContactMaterial(contactMat);
      this.world.addContactMaterial(groundContactMat);

      // 地面静态刚体
      const groundBody = new CANNON.Body({
        mass: 0,
        material: this.matGround
      });
      groundBody.addShape(new CANNON.Plane());
      groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
      this.world.addBody(groundBody);
      this.groundBody = groundBody;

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
     */
    createTileBody(x, y, z, quaternion, halfX, halfY, halfZ) {
      const halfExtents = new CANNON.Vec3(halfX, halfY, halfZ);
      const shape = new CANNON.Box(halfExtents);
      const body = new CANNON.Body({
        mass: 0, // 初始搭建模式为静态 (零重力)
        material: this.matMahjong,
        position: new CANNON.Vec3(x, y, z),
        quaternion: new CANNON.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
      });
      body.addShape(shape);
      this.world.addBody(body);
      return body;
    }

    /**
     * 移除并从物理世界注销刚体
     * @param {CANNON.Body} body 要移除的刚体
     * @returns {void}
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
     */
    setAllTilesDynamic(placedTiles, isDynamic) {
      placedTiles.forEach(t => {
        if (isDynamic) {
          t.body.type = CANNON.Body.DYNAMIC;
          t.body.mass = 1.0;
          t.body.updateMassProperties();
          t.body.wakeUp();
        } else {
          t.body.type = CANNON.Body.STATIC;
          t.body.mass = 0;
          t.body.velocity.set(0, 0, 0);
          t.body.angularVelocity.set(0, 0, 0);
          t.body.updateMassProperties();
        }
      });
    }

    /**
     * 对指定的骨牌施加前向冲量推倒多米诺
     * @param {Object} tileRecord 麻将记录
     * @returns {void}
     */
    pushTile(tileRecord) {
      if (!tileRecord || !tileRecord.body) return;
      const forward = new CANNON.Vec3(0, 0, 8);
      tileRecord.body.quaternion.vmult(forward, forward);
      tileRecord.body.applyImpulse(forward, new CANNON.Vec3(0, 1.2, 0));
      MJM.soundEngine.playClack(1.0, 1.2);
    }

    /**
     * 发射保龄球/金属重球撞击建筑
     * @param {THREE.Scene} scene 场景对象
     * @param {THREE.Vector3} origin 发射起点 (摄像机位置)
     * @param {THREE.Vector3} dir 发射方向单位向量
     * @returns {void}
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
        mass: 12.0,
        material: this.matMahjong,
        shape: new CANNON.Sphere(1.6)
      });

      sphereBody.position.set(origin.x, origin.y, origin.z);
      const velocity = dir.clone().multiplyScalar(42);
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
     */
    triggerExplosion(scene, pt, placedTiles) {
      MJM.soundEngine.playExplosion();

      placedTiles.forEach(t => {
        const bPos = t.body.position;
        const dx = bPos.x - pt.x;
        const dy = bPos.y - pt.y;
        const dz = bPos.z - pt.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.1;

        if (dist < 22) {
          const force = (1 - dist / 22) * 35;
          const impulse = new CANNON.Vec3(
            (dx / dist) * force,
            Math.max((dy / dist) * force, 15),
            (dz / dist) * force
          );
          t.body.applyImpulse(impulse, t.body.position);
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
        const rx = (Math.random() - 0.5) * 4;
        const ry = 4 + Math.random() * 3;
        const rz = (Math.random() - 0.5) * 4;
        t.body.applyImpulse(new CANNON.Vec3(rx, ry, rz), t.body.position);
      });
      MJM.soundEngine.playClack(1.0, 0.7);
    }

    /**
     * 步进物理世界并同步 Mesh 变换
     * @param {THREE.Scene} scene 场景对象
     * @param {Array<Object>} placedTiles 麻将记录列表
     * @returns {void}
     */
    step(scene, placedTiles) {
      this.world.step(1 / 60);

      placedTiles.forEach(t => {
        t.mesh.position.copy(t.body.position);
        t.mesh.quaternion.copy(t.body.quaternion);
      });

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.mesh.position.copy(p.body.position);
        p.mesh.quaternion.copy(p.body.quaternion);

        if (Date.now() - p.birthTime > 15000 || p.body.position.y < -20) {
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
