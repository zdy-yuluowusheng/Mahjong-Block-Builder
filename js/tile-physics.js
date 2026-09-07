/**
 * @file 麻将牌独立物理业务模块
 * @description 负责麻将刚体、真实质量、接触材质、动态切换、推倒与 Mesh 同步
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class TilePhysicsSystem {
    /**
     * @param {CANNON.World} world Cannon 物理世界
     * @param {CANNON.Material} feltMaterial 桌呢物理材质
     * @param {{renderToPhysicsLength:function(number):number, physicsToRenderLength:function(number):number}} units 单位换算器
     */
    constructor(world, feltMaterial, units) {
      this.world = world;
      this.feltMaterial = feltMaterial;
      this.units = units;
      this.config = MJM.TILE_PHYSICS;
      this.material = new CANNON.Material('mahjong-tile');
      this.settleState = new WeakMap();
      this.recentTileContacts = new Map();
      this.lastStaticSupportTime = new WeakMap();
      this.sleepingIslands = new WeakMap();
      // Cannon 0.6.2 的固定步进会重复累计 world.time；业务计时只累计实际子步。
      this.simulationTime = 0;
      this.world.addEventListener('removeBody', event => {
        this.wakeSleepingIsland(event.body);
        this.recentTileContacts.forEach((contact, key) => {
          if (contact.bodyA === event.body || contact.bodyB === event.body) {
            this.recentTileContacts.delete(key);
          }
        });
        this.settleState.delete(event.body);
        this.lastStaticSupportTime.delete(event.body);
      });

      const tileContact = new CANNON.ContactMaterial(this.material, this.material, {
        friction: this.config.tileTileFriction,
        restitution: this.config.tileTileRestitution,
        contactEquationStiffness: this.config.contactEquationStiffness,
        contactEquationRelaxation: this.config.contactEquationRelaxation,
        frictionEquationStiffness: this.config.frictionEquationStiffness,
        frictionEquationRelaxation: this.config.frictionEquationRelaxation
      });

      const feltContact = new CANNON.ContactMaterial(this.feltMaterial, this.material, {
        friction: this.config.tileFeltFriction,
        restitution: this.config.tileFeltRestitution,
        contactEquationStiffness: this.config.contactEquationStiffness,
        contactEquationRelaxation: this.config.contactEquationRelaxation,
        frictionEquationStiffness: this.config.frictionEquationStiffness,
        frictionEquationRelaxation: this.config.frictionEquationRelaxation
      });

      this.world.addContactMaterial(tileContact);
      this.world.addContactMaterial(feltContact);
    }

    /**
     * 创建一张静态麻将刚体。传入值全部为 Three.js 渲染坐标（厘米标尺）。
     */
    createBody(x, y, z, quaternion, halfX, halfY, halfZ) {
      const toPhysics = this.units.renderToPhysicsLength;
      const shape = new CANNON.Box(new CANNON.Vec3(
        toPhysics(halfX),
        toPhysics(halfY),
        toPhysics(halfZ)
      ));

      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.STATIC,
        material: this.material,
        position: new CANNON.Vec3(toPhysics(x), toPhysics(y), toPhysics(z)),
        quaternion: new CANNON.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w),
        linearDamping: this.config.linearDamping,
        angularDamping: this.config.angularDamping,
        // world.allowSleep=false 关闭自动入睡；刚体保留碰撞唤醒能力。
        allowSleep: true,
        sleepSpeedLimit: this.config.sleepSpeedLimit,
        sleepTimeLimit: this.config.sleepTimeLimit
      });

      body.addShape(shape);
      body.addEventListener('wakeup', () => this.wakeSleepingIsland(body));
      body.aabbNeedsUpdate = true;
      this.world.addBody(body);
      this.resetBodySettlement(body);
      return body;
    }

    /**
     * 休眠后 Cannon 不再生成静态/休眠物体间的接触，必须保留入睡时的岛。
     * 碰撞、主动施力或移除任一成员时，在下一次求解前唤醒整岛。
     */
    wakeSleepingIsland(body) {
      const island = this.sleepingIslands.get(body);
      if (!island) return;
      // 先解除关联，避免 wakeup 事件递归，同时保留已经施加的冲量。
      island.forEach(member => this.sleepingIslands.delete(member));
      island.forEach(member => {
        this.resetBodySettlement(member);
        if (member.world === this.world && member.type === CANNON.Body.DYNAMIC) {
          member.wakeUp();
        }
      });
    }

    /**
     * 清除刚体的低能量稳定计时。每次外部施力或切换动态状态时调用。
     */
    resetBodySettlement(body) {
      if (!body) return;
      this.settleState.set(body, {
        stableSince: null,
        wasForcedToSleep: false,
        contactSignature: '',
        lowEnergySince: null,
        lastBlockedReason: 'reset',
        blockedCounts: {},
        anchorPosition: null,
        anchorQuaternion: null,
        lastSleepCandidateDuration: 0,
        lastSleepPositionDrift: 0,
        lastSleepAngleDrift: 0
      });
    }

    /**
     * 原子式切换全部麻将的静态/动态状态。
     */
    setAllDynamic(placedTiles, isDynamic) {
      // 状态切换代表一次新的物理解算，不能沿用上一次运行留下的接触滞回。
      this.recentTileContacts.clear();
      this.lastStaticSupportTime = new WeakMap();
      this.sleepingIslands = new WeakMap();
      this.simulationTime = 0;
      placedTiles.forEach(tile => {
        const body = tile.body;
        if (!body) return;

        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.force.set(0, 0, 0);
        body.torque.set(0, 0, 0);
        body.type = isDynamic ? CANNON.Body.DYNAMIC : CANNON.Body.STATIC;
        body.mass = isDynamic ? this.config.massKg : 0;
        body.updateMassProperties();
        body.aabbNeedsUpdate = true;
        this.resetBodySettlement(body);

        if (isDynamic) {
          body.wakeUp();
        } else {
          body.sleep();
        }
      });
    }

    /**
     * 按目标速度变化计算冲量，在质心上方推动麻将翻倒。
     */
    pushTile(tileRecord) {
      if (!tileRecord || !tileRecord.body) return;
      const body = tileRecord.body;
      if (body.type !== CANNON.Body.DYNAMIC || body.mass <= 0) return;
      this.resetBodySettlement(body);

      const localDirection = new CANNON.Vec3(0, 0, 1);
      const direction = new CANNON.Vec3();
      body.quaternion.vmult(localDirection, direction);
      direction.y = 0;

      if (direction.norm2() < 1e-8) {
        direction.set(0, 0, 1);
      } else {
        direction.normalize();
      }

      const impulseMagnitude = body.mass * this.config.pushDeltaVelocityDmPerSec;
      direction.mult(impulseMagnitude, direction);
      body.applyImpulse(
        direction,
        new CANNON.Vec3(0, this.config.pushRelativeHeightDm, 0)
      );
      body.wakeUp();

      if (MJM.soundEngine) {
        MJM.soundEngine.playClack(1.0, 1.2);
      }
    }

    /** 清除一个稳定候选窗口，但保留最新接触签名。 */
    clearSettlementCandidate(state) {
      state.stableSince = null;
      state.anchorPosition = null;
      state.anchorQuaternion = null;
    }

    /** 记录导致稳定窗口被清空的原因，供专项场景诊断和回归测试使用。 */
    recordBlockedReason(state, reason) {
      state.lastBlockedReason = reason;
      state.blockedCounts[reason] = (state.blockedCounts[reason] || 0) + 1;
    }

    /** 记录接触岛进入低能量状态时的姿态，用于限制休眠前爬移。 */
    beginSettlementCandidate(state, body) {
      state.stableSince = this.simulationTime;
      state.anchorPosition = body.position.clone();
      state.anchorQuaternion = body.quaternion.clone();
    }

    /** 计算两个四元数之间最短旋转角。 */
    quaternionAngle(a, b) {
      const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
      return 2 * Math.acos(Math.min(1, Math.max(-1, dot)));
    }

    /**
     * 对相互接触的麻将按“接触岛”整体休眠。
     * 休眠条件同时要求：岛与静态支撑相连、接触拓扑持续不变、全部牌低速，
     * 并且候选窗口内没有发生可见的平移或旋转爬移。
     * @param {Array<Object>} placedTiles 场景中已放置的麻将记录对象列表
     * @returns {void}
     * @throws {never} 内部计算确保安全遍历，不抛出异常
     */
    stabilizeBodies(placedTiles) {
      this.simulationTime += this.config.fixedTimeStep;
      const dynamicBodies = [];
      const bodySet = new Set();

      placedTiles.forEach(tile => {
        const body = tile.body;
        if (!body || body.type !== CANNON.Body.DYNAMIC) return;
        dynamicBodies.push(body);
        bodySet.add(body);
      });

      if (dynamicBodies.length === 0) return;

      const adjacency = new Map();
      const contactKeys = new Map();
      const directlySupported = new Set();
      const currentlySupported = new Set();
      dynamicBodies.forEach(body => {
        adjacency.set(body, new Set());
        contactKeys.set(body, new Set());
      });

      const contacts = this.world.contacts || [];
      const now = this.simulationTime;
      contacts.forEach(contact => {
        const biIsTile = bodySet.has(contact.bi);
        const bjIsTile = bodySet.has(contact.bj);
        if (!biIsTile && !bjIsTile) return;

        if (biIsTile) {
          const otherId = contact.bj ? contact.bj.id : 'world';
          contactKeys.get(contact.bi).add(String(otherId));
        }
        if (bjIsTile) {
          const otherId = contact.bi ? contact.bi.id : 'world';
          contactKeys.get(contact.bj).add(String(otherId));
        }

        if (biIsTile && bjIsTile) {
          const lowId = Math.min(contact.bi.id, contact.bj.id);
          const highId = Math.max(contact.bi.id, contact.bj.id);
          this.recentTileContacts.set(lowId + ':' + highId, {
            bodyA: contact.bi,
            bodyB: contact.bj,
            lastSeen: now
          });
          return;
        }

        // ni 指向 body i 外部；约束施加给 i/j 的法向方向分别为 -ni / +ni。
        if (biIsTile && contact.bj && contact.bj.type !== CANNON.Body.DYNAMIC) {
          if (-contact.ni.y >= this.config.settleSupportNormalMinY) {
            this.lastStaticSupportTime.set(contact.bi, now);
            currentlySupported.add(contact.bi);
          }
        }
        if (bjIsTile && contact.bi && contact.bi.type !== CANNON.Body.DYNAMIC) {
          if (contact.ni.y >= this.config.settleSupportNormalMinY) {
            this.lastStaticSupportTime.set(contact.bj, now);
            currentlySupported.add(contact.bj);
          }
        }
      });

      // Cannon 的 Box-Box 边缘接触会因数值误差在相邻子步间闪断。短时保留最近
      // 接触边，使悬臂链的业务接触岛连续；超过滞回时间后立即删除，真实分离不受影响。
      this.recentTileContacts.forEach((recent, key) => {
        const isExpired = now - recent.lastSeen > this.config.settleContactGraceTime;
        if (isExpired || !bodySet.has(recent.bodyA) || !bodySet.has(recent.bodyB)) {
          this.recentTileContacts.delete(key);
          return;
        }
        adjacency.get(recent.bodyA).add(recent.bodyB);
        adjacency.get(recent.bodyB).add(recent.bodyA);
        contactKeys.get(recent.bodyA).add(String(recent.bodyB.id));
        contactKeys.get(recent.bodyB).add(String(recent.bodyA.id));
      });

      dynamicBodies.forEach(body => {
        const lastSupportedAt = this.lastStaticSupportTime.get(body);
        if (lastSupportedAt !== undefined &&
            now - lastSupportedAt <= this.config.settleContactGraceTime) {
          directlySupported.add(body);
          contactKeys.get(body).add('static-support');
        }
      });

      const visited = new Set();
      dynamicBodies.forEach(rootBody => {
        if (visited.has(rootBody)) return;

        const island = [];
        const stack = [rootBody];
        visited.add(rootBody);
        while (stack.length > 0) {
          const body = stack.pop();
          island.push(body);
          adjacency.get(body).forEach(neighbor => {
            if (visited.has(neighbor)) return;
            visited.add(neighbor);
            stack.push(neighbor);
          });
        }

        const sleepingCount = island.reduce((count, body) =>
          count + (body.sleepState === CANNON.Body.SLEEPING ? 1 : 0), 0);

        if (sleepingCount === island.length) {
          island.forEach(body => {
            const state = this.settleState.get(body);
            if (state) {
              state.wasForcedToSleep = true;
              state.lastBlockedReason = 'sleeping';
            }
          });
          return;
        }

        // 一个已休眠接触岛被局部撞醒时，整岛同步唤醒，避免有限质量/无限质量混解。
        if (sleepingCount > 0) {
          island.forEach(body => {
            body.wakeUp();
            this.resetBodySettlement(body);
          });
          return;
        }

        const hasStaticSupport = island.some(body => directlySupported.has(body));
        const allContacted = island.every(body => contactKeys.get(body).size > 0);
        const allLowEnergy = island.every(body =>
          body.velocity.norm() <= this.config.settleLinearSpeedLimit &&
          body.angularVelocity.norm() <= this.config.settleAngularSpeedLimit
        );

        // 只把接触岛成员变化视为拓扑变化。Box 的同一接触面会在 1~4 个接触点间
        // 高频切换，若按具体接触对逐牌重置，将永远无法识别已经稳定的牌堆。
        const islandSignature = island.map(body => body.id).sort((a, b) => a - b).join(',');
        let topologyChanged = false;
        island.forEach(body => {
          let state = this.settleState.get(body);
          if (!state) {
            this.resetBodySettlement(body);
            state = this.settleState.get(body);
          }
          if (state.contactSignature !== islandSignature) topologyChanged = true;
          state.contactSignature = islandSignature;
        });

        if (!hasStaticSupport || !allContacted || !allLowEnergy || topologyChanged) {
          const blockedReason = !hasStaticSupport ? 'no-static-support' :
            (!allContacted ? 'contact-gap' : (!allLowEnergy ? 'high-energy' : 'topology-change'));
          island.forEach(body => {
            const state = this.settleState.get(body);
            this.clearSettlementCandidate(state);
            state.lowEnergySince = null;
            state.wasForcedToSleep = false;
            this.recordBlockedReason(state, blockedReason);
          });
          return;
        }

        island.forEach(body => {
          const state = this.settleState.get(body);
          if (state.lowEnergySince === null) state.lowEnergySince = now;
        });
        const lowEnergySince = Math.max.apply(null, island.map(body =>
          this.settleState.get(body).lowEnergySince
        ));
        const lowEnergyDuration = now - lowEnergySince;

        // 低能量接触已持续存在时先消除求解器微速度；位姿窗口仍独立判断，
        // 因而持续翻倒、滑动或接触岛变化仍不会被直接休眠。
        if (lowEnergyDuration >= this.config.settleDampingDelay) {
          // 渐进阻尼：随低能量持续时间自动增强衰减，加速残余抖动消散
          const decay = Math.max(0.02, 1 - (lowEnergyDuration - this.config.settleDampingDelay) * 3);
          island.forEach(body => {
            body.velocity.mult(this.config.settleLinearVelocityScale * decay, body.velocity);
            body.angularVelocity.mult(this.config.settleAngularVelocityScale * decay, body.angularVelocity);
            // 死区消除：过滤 SPOOK 求解器在接触面上每子步产生的微幅脉冲，彻底抚平高频微震
            if (body.velocity.norm2() < 0.0004) {
              body.velocity.set(0, 0, 0);
            }
            if (body.angularVelocity.norm2() < 0.0025) {
              body.angularVelocity.set(0, 0, 0);
            }
          });
        }

        const missingCandidate = island.some(body =>
          this.settleState.get(body).stableSince === null
        );
        if (missingCandidate) {
          island.forEach(body => {
            const state = this.settleState.get(body);
            this.beginSettlementCandidate(state, body);
            state.lastBlockedReason = 'candidate-start';
          });
          return;
        }

        const poseDrifted = island.some(body => {
          const state = this.settleState.get(body);
          return body.position.distanceTo(state.anchorPosition) > this.config.settleMaxPositionDriftDm ||
            this.quaternionAngle(body.quaternion, state.anchorQuaternion) > this.config.settleMaxAngleDriftRad;
        });
        if (poseDrifted) {
          island.forEach(body => {
            const state = this.settleState.get(body);
            this.beginSettlementCandidate(state, body);
            this.recordBlockedReason(state, 'pose-drift');
          });
          return;
        }

        // 以最后一张进入候选状态的牌为准，确保整岛每张牌都完整稳定了足够时间。
        const stableSince = Math.max.apply(null, island.map(body =>
          this.settleState.get(body).stableSince
        ));
        const stableDuration = now - stableSince;

        if (stableDuration < this.config.settleTimeLimit) {
          island.forEach(body => {
            this.settleState.get(body).lastBlockedReason = 'candidate-wait';
          });
          return;
        }

        // 滞回只用于保持稳定计时连续，真正 sleep 的这个子步仍必须确认岛与
        // 静态桌面存在当前接触，避免刚离开支撑面的低速结构被悬空冻结。
        if (!island.some(body => currentlySupported.has(body))) {
          island.forEach(body => {
            this.settleState.get(body).lastBlockedReason = 'support-confirmation';
          });
          return;
        }

        const sleepingIsland = new Set(island);
        island.forEach(body => {
          const state = this.settleState.get(body);
          state.lastSleepCandidateDuration = stableDuration;
          state.lastSleepPositionDrift = body.position.distanceTo(state.anchorPosition);
          state.lastSleepAngleDrift = this.quaternionAngle(body.quaternion, state.anchorQuaternion);
          state.lowEnergySince = null;
          state.lastBlockedReason = 'sleeping';
          body.velocity.set(0, 0, 0);
          body.angularVelocity.set(0, 0, 0);
          body.force.set(0, 0, 0);
          body.torque.set(0, 0, 0);
          body.sleep();
          this.sleepingIslands.set(body, sleepingIsland);
          this.clearSettlementCandidate(state);
          state.wasForcedToSleep = true;
        });
      });
    }

    /**
     * 将 Cannon 分米坐标同步回 Three.js 厘米坐标。
     */
    syncMeshes(placedTiles) {
      const toRender = this.units.physicsToRenderLength;
      placedTiles.forEach(tile => {
        if (!tile.body || !tile.mesh) return;

        const body = tile.body;
        const position = body.position;
        const quaternion = body.quaternion;
        tile.mesh.position.set(
          toRender(position.x),
          toRender(position.y),
          toRender(position.z)
        );
        tile.mesh.quaternion.copy(quaternion);
      });
    }
  }

  MJM.TilePhysicsSystem = TilePhysicsSystem;
})(window.MJM);
