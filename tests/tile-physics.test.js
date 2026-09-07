/**
 * 浏览器内真实 Cannon.js 物理基准测试。
 * 打开 tests/physics-test.html 即可运行，不依赖构建工具。
 */

(function () {
  const results = [];
  window.MJM.soundEngine = { playClack: function () {} };

  function fakeMesh() {
    return {
      position: {
        x: 0,
        y: 0,
        z: 0,
        set: function (x, y, z) {
          this.x = x;
          this.y = y;
          this.z = z;
        }
      },
      quaternion: {
        x: 0,
        y: 0,
        z: 0,
        w: 1,
        copy: function (q) {
          this.x = q.x;
          this.y = q.y;
          this.z = q.z;
          this.w = q.w;
        }
      }
    };
  }

  function flatQuaternion() {
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    return q;
  }

  function backQuaternion() {
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), Math.PI / 2);
    return q;
  }

  function sideQuaternion() {
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), Math.PI / 2);
    return q;
  }

  function poseQuaternion(pose, rotSteps) {
    const q = new CANNON.Quaternion();
    const rotationY = (rotSteps || 0) * Math.PI / 2;
    if (pose === 'flat') {
      q.setFromEuler(-Math.PI / 2, rotationY, 0, 'YXZ');
    } else if (pose === 'back') {
      q.setFromEuler(Math.PI / 2, rotationY, 0, 'YXZ');
    } else if (pose === 'side') {
      q.setFromEuler(0, rotationY, Math.PI / 2, 'YXZ');
    } else {
      q.setFromEuler(0, rotationY, 0, 'YXZ');
    }
    return q;
  }

  function createTile(manager, options) {
    const opts = options || {};
    const q = opts.quaternion || new CANNON.Quaternion(0, 0, 0, 1);
    const mesh = fakeMesh();
    const body = manager.createTileBody(
      opts.x || 0,
      opts.y === undefined ? 1.6 : opts.y,
      opts.z || 0,
      q,
      window.MJM.TILE_PHYSICS.widthRender / 2,
      window.MJM.TILE_PHYSICS.heightRender / 2,
      window.MJM.TILE_PHYSICS.depthRender / 2
    );
    return { body: body, mesh: mesh, pose: opts.pose || 'standing', rotSteps: 0 };
  }

  function step(manager, tiles, seconds, frameRate) {
    const frames = Math.round(seconds * frameRate);
    for (let i = 0; i < frames; i++) {
      manager.step({ remove: function () {} }, tiles, 1 / frameRate);
    }
  }

  function stepUntilSleeping(manager, tiles, maxSeconds, frameRate) {
    const frames = Math.round(maxSeconds * frameRate);
    for (let i = 0; i < frames; i++) {
      manager.step({ remove: function () {} }, tiles, 1 / frameRate);
      if (tiles.every(function (tile) {
        return tile.body.sleepState === CANNON.Body.SLEEPING;
      })) {
        return (i + 1) / frameRate;
      }
    }
    return maxSeconds;
  }

  function quaternionAngle(a, b) {
    const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
    return 2 * Math.acos(Math.min(1, Math.max(-1, dot)));
  }

  /**
   * 记录最终连续低能量窗口中的位姿变化。
   * 这能够区分“休眠以后不动”和“休眠以前一边抖一边爬移”。
   */
  function stepUntilSleepingWithMetrics(manager, tiles, maxSeconds, frameRate) {
    const config = window.MJM.TILE_PHYSICS;
    const frames = Math.round(maxSeconds * frameRate);
    const measuredWindow = config.settleTimeLimit - config.settleDampingDelay;
    const historyLimit = Math.floor(measuredWindow * frameRate) + 1;
    const histories = tiles.map(function () { return []; });
    const wasSleeping = tiles.map(function (tile) {
      return tile.body.sleepState === CANNON.Body.SLEEPING;
    });
    const lastSleepDrift = tiles.map(function () { return 0; });
    const lastSleepAngle = tiles.map(function () { return 0; });
    let sawPartialSleep = false;

    for (let i = 0; i < frames; i++) {
      manager.step({ remove: function () {} }, tiles, 1 / frameRate);

      tiles.forEach(function (tile, index) {
        const isSleeping = tile.body.sleepState === CANNON.Body.SLEEPING;
        if (!isSleeping && wasSleeping[index]) {
          histories[index] = [];
          lastSleepDrift[index] = 0;
          lastSleepAngle[index] = 0;
        }
        const isLowEnergy = tile.body.velocity.norm() <= config.settleLinearSpeedLimit &&
          tile.body.angularVelocity.norm() <= config.settleAngularSpeedLimit;
        if (!isSleeping && !isLowEnergy) {
          histories[index] = [];
        } else if ((!isSleeping && isLowEnergy) || (isSleeping && !wasSleeping[index])) {
          histories[index].push({
            position: tile.body.position.clone(),
            quaternion: tile.body.quaternion.clone()
          });
          if (histories[index].length > historyLimit) histories[index].shift();
        }

        // 每张牌在自己的休眠边沿结算，避免把不同接触岛的正常运动混在一起。
        if (isSleeping && !wasSleeping[index] && histories[index].length > 0) {
          const anchor = histories[index][0];
          let bodyMaxDrift = 0;
          let bodyMaxAngle = 0;
          histories[index].forEach(function (pose) {
            const dx = pose.position.x - anchor.position.x;
            const dz = pose.position.z - anchor.position.z;
            bodyMaxDrift = Math.max(
              bodyMaxDrift,
              Math.sqrt(dx * dx + dz * dz)
            );
            bodyMaxAngle = Math.max(
              bodyMaxAngle,
              quaternionAngle(pose.quaternion, anchor.quaternion)
            );
          });
          lastSleepDrift[index] = bodyMaxDrift;
          lastSleepAngle[index] = bodyMaxAngle;
          histories[index] = [];
        }

        wasSleeping[index] = isSleeping;
      });

      const sleepingCount = tiles.reduce(function (count, tile) {
        return count + (tile.body.sleepState === CANNON.Body.SLEEPING ? 1 : 0);
      }, 0);
      if (sleepingCount > 0 && sleepingCount < tiles.length) sawPartialSleep = true;

      if (sleepingCount === tiles.length) {
        const maxDrift = Math.max.apply(null, lastSleepDrift);
        const maxAngle = Math.max.apply(null, lastSleepAngle);
        return {
          seconds: (i + 1) / frameRate,
          maxLowEnergyDrift: maxDrift,
          maxLowEnergyAngle: maxAngle,
          maxDriftIndex: lastSleepDrift.indexOf(maxDrift),
          maxAngleIndex: lastSleepAngle.indexOf(maxAngle),
          sawPartialSleep: sawPartialSleep
        };
      }
    }

    return {
      seconds: maxSeconds,
      maxLowEnergyDrift: Infinity,
      maxLowEnergyAngle: Infinity,
      sawPartialSleep: sawPartialSleep
    };
  }

  function createPyramid(manager) {
    const tiles = [];
    for (let row = -1; row <= 1; row++) {
      for (let column = -1; column <= 1; column++) {
        tiles.push(createTile(manager, {
          x: column * 2.5,
          y: 0.8,
          z: row * 3.3,
          quaternion: flatQuaternion(),
          pose: 'flat'
        }));
      }
    }
    for (let row = -0.5; row <= 0.5; row++) {
      for (let column = -0.5; column <= 0.5; column++) {
        tiles.push(createTile(manager, {
          x: column * 2.5,
          y: 2.4,
          z: row * 3.3,
          quaternion: flatQuaternion(),
          pose: 'flat'
        }));
      }
    }
    tiles.push(createTile(manager, {
      y: 4.0,
      quaternion: flatQuaternion(),
      pose: 'flat'
    }));
    return tiles;
  }

  function createBridge(manager) {
    const tiles = [];
    window.MJM.BLUEPRINTS.bridge(function (tileId, x, y, z, pose, rotSteps) {
      tiles.push(createTile(manager, {
        x: x,
        y: y,
        z: z,
        pose: pose,
        quaternion: poseQuaternion(pose, rotSteps)
      }));
    });
    return tiles;
  }

  function shakeDeterministically(manager, tiles) {
    const originalRandom = Math.random;
    const randomValues = [0.18, 0.72, 0.41, 0.83, 0.27, 0.64, 0.35];
    let randomIndex = 0;
    Math.random = function () {
      const value = randomValues[randomIndex % randomValues.length];
      randomIndex++;
      return value;
    };
    try {
      manager.shake(tiles);
    } finally {
      Math.random = originalRandom;
    }
  }

  function getMotionSummary(tiles) {
    return tiles.reduce(function (summary, tile) {
      summary.awake += tile.body.sleepState === CANNON.Body.SLEEPING ? 0 : 1;
      summary.maxLinear = Math.max(summary.maxLinear, tile.body.velocity.norm());
      summary.maxAngular = Math.max(summary.maxAngular, tile.body.angularVelocity.norm());
      return summary;
    }, { awake: 0, maxLinear: 0, maxAngular: 0 });
  }

  function getSettlementDiagnostics(manager, tiles) {
    const reasons = {};
    const resets = {};
    tiles.forEach(function (tile) {
      const state = manager.tilePhysics.settleState.get(tile.body);
      const reason = state ? state.lastBlockedReason : 'missing-state';
      reasons[reason] = (reasons[reason] || 0) + 1;
      if (state && state.blockedCounts) {
        Object.keys(state.blockedCounts).forEach(function (blockedReason) {
          resets[blockedReason] = (resets[blockedReason] || 0) + state.blockedCounts[blockedReason];
        });
      }
    });
    const current = Object.keys(reasons).sort().map(function (reason) {
      return reason + '=' + reasons[reason];
    }).join(', ');
    const history = Object.keys(resets).sort().map(function (reason) {
      return reason + '=' + resets[reason];
    }).join(', ');
    return '当前[' + current + '] 历史[' + history + ']';
  }

  function closeTo(actual, expected, tolerance) {
    return Math.abs(actual - expected) <= tolerance;
  }

  function test(name, fn) {
    try {
      const detail = fn();
      results.push({ name: name, pass: true, detail: detail || '通过' });
    } catch (error) {
      results.push({ name: name, pass: false, detail: error.message });
    }
  }

  function observation(name, fn) {
    try {
      results.push({ name: name, pass: null, detail: fn() });
    } catch (error) {
      results.push({ name: name, pass: null, detail: error.message });
    }
  }

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  test('真实常量与单位换算', function () {
    const manager = new window.MJM.PhysicsManager();
    assert(closeTo(manager.world.gravity.y, -98.1, 1e-9), '重力不是 -98.1dm/s²');
    assert(closeTo(window.MJM.TILE_PHYSICS.massKg, 0.018, 1e-9), '麻将质量不是 18g');
    assert(closeTo(manager.renderToPhysicsLength(3.2), 0.32, 1e-9), '厘米到分米换算错误');
    assert(manager.world.broadphase instanceof CANNON.SAPBroadphase, '未使用 SAPBroadphase');
    assert(manager.world.allowSleep === false, 'Cannon 原生逐刚体休眠仍处于开启状态');
    return '18g；重力 -98.1dm/s²；3.2cm → 0.32dm；原生休眠已关闭';
  });

  test('碰撞体使用真实本地尺寸', function () {
    const manager = new window.MJM.PhysicsManager();
    const tile = createTile(manager, { y: 1.6 });
    const half = tile.body.shapes[0].halfExtents;
    assert(closeTo(half.x, 0.12, 1e-9), '碰撞体半宽错误');
    assert(closeTo(half.y, 0.16, 1e-9), '碰撞体半长错误');
    assert(closeTo(half.z, 0.08, 1e-9), '碰撞体半厚错误');
    manager.setAllTilesDynamic([tile], true);
    assert(closeTo(tile.body.mass, 0.018, 1e-9), '动态质量错误');
    return 'Box 半尺寸 0.12 × 0.16 × 0.08dm';
  });

  test('自由落体时间', function () {
    const manager = new window.MJM.PhysicsManager();
    const tile = createTile(manager, { y: 4.0, quaternion: flatQuaternion(), pose: 'flat' });
    manager.setAllTilesDynamic([tile], true);
    let elapsed = 0;
    let contacted = false;

    for (let i = 0; i < 30; i++) {
      manager.step({ remove: function () {} }, [tile], 1 / 120);
      elapsed += 1 / 120;
      if (tile.body.position.y <= 0.081) {
        contacted = true;
        break;
      }
    }

    assert(contacted, '麻将未在预期时间内接触桌面');
    assert(elapsed >= 0.072 && elapsed <= 0.095, '落地时间超出设计范围：' + elapsed.toFixed(4) + 's');
    return '接触时间 ' + elapsed.toFixed(4) + 's';
  });

  test('30/60/120Hz 物理时间一致', function () {
    const positions = [];
    [30, 60, 120].forEach(function (fps) {
      const manager = new window.MJM.PhysicsManager();
      const tile = createTile(manager, { y: 100, quaternion: flatQuaternion(), pose: 'flat' });
      manager.setAllTilesDynamic([tile], true);
      step(manager, [tile], 0.2, fps);
      positions.push(tile.body.position.y);
    });

    const spread = Math.max.apply(null, positions) - Math.min.apply(null, positions);
    assert(spread < 0.03, '不同刷新率位置差异过大：' + positions.map(v => v.toFixed(4)).join(', '));
    return '0.2s 后 Y=' + positions.map(v => v.toFixed(4)).join(' / ') + 'dm';
  });

  test('单张竖牌静止稳定', function () {
    const manager = new window.MJM.PhysicsManager();
    const tile = createTile(manager, { y: 1.6 });
    manager.setAllTilesDynamic([tile], true);
    step(manager, [tile], 2, 60);
    const q = tile.body.quaternion;
    const tilt = Math.sqrt(q.x * q.x + q.z * q.z);
    assert(tilt < 0.02, '竖牌发生明显自发倾斜：' + tilt.toFixed(5));
    assert(Math.abs(tile.body.position.x) < 0.005 && Math.abs(tile.body.position.z) < 0.005, '竖牌发生水平漂移');
    return '2s 后倾斜量 ' + tilt.toFixed(5);
  });

  test('单张平放牌落桌稳定', function () {
    const manager = new window.MJM.PhysicsManager();
    const tile = createTile(manager, { y: 0.8, quaternion: flatQuaternion(), pose: 'flat' });
    manager.setAllTilesDynamic([tile], true);
    step(manager, [tile], 2, 60);
    const q = tile.body.quaternion;
    assert(Math.abs(tile.mesh.position.y - 0.8) < 0.08,
      '平放牌中心高度异常：' + tile.mesh.position.y.toFixed(4) +
      '；q=' + [q.x, q.y, q.z, q.w].map(v => v.toFixed(4)).join(','));
    return '最终高度 ' + tile.mesh.position.y.toFixed(3) + 'cm';
  });

  test('四种放置姿态与碰撞体一致', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [
      createTile(manager, { x: -6, y: 0.8, quaternion: flatQuaternion(), pose: 'flat' }),
      createTile(manager, { x: -2, y: 0.8, quaternion: backQuaternion(), pose: 'back' }),
      createTile(manager, { x: 2, y: 1.6, pose: 'standing' }),
      createTile(manager, { x: 6, y: 1.2, quaternion: sideQuaternion(), pose: 'side' })
    ];
    const expectedHeights = [0.8, 0.8, 1.6, 1.2];
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 2, 60);
    const heights = tiles.map(tile => tile.mesh.position.y);
    heights.forEach(function (height, index) {
      assert(Math.abs(height - expectedHeights[index]) < 0.08,
        '姿态 ' + index + ' 高度异常：' + height.toFixed(4) + 'cm');
    });
    return '中心高度 ' + heights.map(v => v.toFixed(3)).join(' / ') + 'cm';
  });

  test('双层平放牌堆稳定', function () {
    const manager = new window.MJM.PhysicsManager();
    const bottom = createTile(manager, { y: 0.8, quaternion: flatQuaternion(), pose: 'flat' });
    const top = createTile(manager, { y: 2.4, quaternion: flatQuaternion(), pose: 'flat' });
    const tiles = [bottom, top];
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 2, 60);
    assert(Math.abs(bottom.mesh.position.y - 0.8) < 0.08, '底层牌高度漂移：' + bottom.mesh.position.y.toFixed(4));
    assert(Math.abs(top.mesh.position.y - 2.4) < 0.12, '顶层牌高度漂移：' + top.mesh.position.y.toFixed(4));
    return '最终高度 ' + bottom.mesh.position.y.toFixed(3) + ' / ' + top.mesh.position.y.toFixed(3) + 'cm';
  });

  test('相连接触岛不会逐张休眠', function () {
    const manager = new window.MJM.PhysicsManager();
    const bottom = createTile(manager, { y: 0.8, quaternion: flatQuaternion(), pose: 'flat' });
    const top = createTile(manager, { y: 2.4, quaternion: flatQuaternion(), pose: 'flat' });
    const tiles = [bottom, top];
    manager.setAllTilesDynamic(tiles, true);

    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 3, 120);
    const motion = getMotionSummary(tiles);
    assert(tiles.every(function (tile) {
      return tile.body.sleepState === CANNON.Body.SLEEPING;
    }), '双层牌堆没有进入休眠；最大线/角速度=' + motion.maxLinear.toFixed(5) +
      'dm/s / ' + motion.maxAngular.toFixed(5) + 'rad/s；低能量位移/转角=' +
      metrics.maxLowEnergyDrift.toFixed(5) + 'dm / ' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad');
    assert(!metrics.sawPartialSleep, '同一个接触岛出现了部分牌先休眠');
    return metrics.seconds.toFixed(2) + 's 整岛同步休眠';
  });

  test('标准推牌能够产生翻倒', function () {
    const manager = new window.MJM.PhysicsManager();
    const tile = createTile(manager, { y: 1.6 });
    manager.setAllTilesDynamic([tile], true);
    step(manager, [tile], 0.1, 120);
    manager.pushTile(tile);
    const initialAngularSpeed = tile.body.angularVelocity.norm();
    let maxTilt = 0;
    let minHeight = Infinity;
    for (let i = 0; i < 144; i++) {
      manager.step({ remove: function () {} }, [tile], 1 / 120);
      const currentQ = tile.body.quaternion;
      maxTilt = Math.max(maxTilt, Math.sqrt(currentQ.x * currentQ.x + currentQ.z * currentQ.z));
      minHeight = Math.min(minHeight, tile.mesh.position.y);
    }
    const q = tile.body.quaternion;
    const tilt = Math.sqrt(q.x * q.x + q.z * q.z);
    assert(maxTilt > 0.45 && minHeight < 1.25,
      '标准推牌未使麻将明显翻倒；初始角速度=' + initialAngularSpeed.toFixed(4) +
      '；最大倾斜量=' + maxTilt.toFixed(4) + '；最低高度=' + minHeight.toFixed(3) + 'cm');
    return '初始角速度 ' + initialAngularSpeed.toFixed(3) +
      'rad/s；最大倾斜量 ' + maxTilt.toFixed(4) + '；最低高度 ' + minHeight.toFixed(3) +
      'cm；最终倾斜量 ' + tilt.toFixed(4);
  });

  test('三阶牌堆微震后能够完全停止', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = createPyramid(manager);
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 0.5, 60);
    shakeDeterministically(manager, tiles);
    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 10, 60);
    const settleSeconds = metrics.seconds;

    const motion = getMotionSummary(tiles);
    assert(motion.awake === 0,
      '微震 10s 后仍有 ' + motion.awake + ' 张牌未休眠；最大线速度=' +
      motion.maxLinear.toFixed(5) + 'dm/s；最大角速度=' + motion.maxAngular.toFixed(5) + 'rad/s');
    assert(settleSeconds <= 6, '微震后停止过慢：' + settleSeconds.toFixed(2) + 's');
    return '14 张牌在 ' + settleSeconds.toFixed(2) + 's 内全部休眠；残余线/角速度 ' +
      motion.maxLinear.toFixed(5) + 'dm/s / ' + motion.maxAngular.toFixed(5) + 'rad/s';
  });

  test('多牌撞击后停止且不再漂移', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = createPyramid(manager);
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 0.5, 60);

    const impacted = tiles[tiles.length - 1];
    manager.tilePhysics.resetBodySettlement(impacted.body);
    impacted.body.applyImpulse(
      new CANNON.Vec3(impacted.body.mass * 2.5, impacted.body.mass * 1.5, impacted.body.mass * 0.8),
      new CANNON.Vec3(0, 0.06, 0)
    );
    impacted.body.wakeUp();
    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 10, 60);
    const settleSeconds = metrics.seconds;

    const motion = getMotionSummary(tiles);
    assert(motion.awake === 0,
      '撞击 10s 后仍有 ' + motion.awake + ' 张牌未休眠；最大线速度=' +
      motion.maxLinear.toFixed(5) + 'dm/s；最大角速度=' + motion.maxAngular.toFixed(5) + 'rad/s');
    assert(settleSeconds <= 6, '撞击后停止过慢：' + settleSeconds.toFixed(2) + 's');
    assert(metrics.maxLowEnergyDrift <= window.MJM.TILE_PHYSICS.settleMaxPositionDriftDm * 1.1,
      '最终低能量阶段仍发生横向爬移：' + metrics.maxLowEnergyDrift.toFixed(5) +
      'dm；牌=' + metrics.maxDriftIndex);
    assert(metrics.maxLowEnergyAngle <= window.MJM.TILE_PHYSICS.settleMaxAngleDriftRad * 1.1,
      '最终低能量阶段仍发生角度抖动：' + metrics.maxLowEnergyAngle.toFixed(5) +
      'rad；牌=' + metrics.maxAngleIndex + '；内部=' +
      manager.tilePhysics.settleState.get(tiles[metrics.maxAngleIndex].body).lastSleepAngleDrift.toFixed(5) +
      '；候选=' + manager.tilePhysics.settleState.get(tiles[metrics.maxAngleIndex].body).lastSleepCandidateDuration.toFixed(3) + 's');

    const settledPositions = tiles.map(function (tile) { return tile.body.position.clone(); });
    step(manager, tiles, 2, 60);
    const maxDrift = Math.max.apply(null, tiles.map(function (tile, index) {
      return tile.body.position.distanceTo(settledPositions[index]);
    }));
    assert(maxDrift < 1e-8, '休眠后仍发生位置漂移：' + maxDrift.toExponential(3) + 'dm');
    return settleSeconds.toFixed(2) + 's 内全部休眠；低能量阶段最大位移/转角 ' +
      metrics.maxLowEnergyDrift.toFixed(5) + 'dm / ' + metrics.maxLowEnergyAngle.toFixed(5) +
      'rad；休眠后最大漂移 ' + maxDrift.toExponential(2) + 'dm';
  });

  test('不规则倒塌牌堆低能量阶段不爬移', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [];
    for (let index = 0; index < 8; index++) {
      const q = new CANNON.Quaternion();
      q.setFromEuler(
        0.18 + (index % 3) * 0.17,
        (index % 2 === 0 ? 1 : -1) * (0.12 + index * 0.025),
        (index - 3.5) * 0.07,
        'XYZ'
      );
      tiles.push(createTile(manager, {
        x: (index % 4 - 1.5) * 2.8,
        y: 5.0 + Math.floor(index / 4) * 3.7 + (index % 2) * 0.6,
        z: (Math.floor(index / 4) - 0.5) * 2.8,
        quaternion: q
      }));
    }
    const initialHeights = tiles.map(function (tile) { return tile.body.position.y; });
    manager.setAllTilesDynamic(tiles, true);
    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 10, 120);

    const collapsed = tiles.some(function (tile, index) {
      return initialHeights[index] - tile.body.position.y > 0.20;
    });
    assert(collapsed, '不规则牌堆没有发生明显倒塌，测试场景无效');
    assert(tiles.every(function (tile) {
      return tile.body.sleepState === CANNON.Body.SLEEPING;
    }), '倒塌牌堆 10s 后仍未完全休眠');
    assert(metrics.maxLowEnergyDrift <= window.MJM.TILE_PHYSICS.settleMaxPositionDriftDm * 1.1,
      '倒塌牌堆低能量阶段横移过大：' + metrics.maxLowEnergyDrift.toFixed(5) +
      'dm；牌=' + metrics.maxDriftIndex + '；内部=' +
      manager.tilePhysics.settleState.get(tiles[metrics.maxDriftIndex].body).lastSleepPositionDrift.toFixed(5) +
      '；候选=' + manager.tilePhysics.settleState.get(tiles[metrics.maxDriftIndex].body).lastSleepCandidateDuration.toFixed(3) + 's');
    assert(metrics.maxLowEnergyAngle <= window.MJM.TILE_PHYSICS.settleMaxAngleDriftRad * 1.1,
      '倒塌牌堆低能量阶段转角过大：' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad');
    return metrics.seconds.toFixed(2) + 's 完全休眠；低能量最大位移/转角 ' +
      metrics.maxLowEnergyDrift.toFixed(5) + 'dm / ' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad';
  });

  test('跨海悬臂飞桥微震后能够收敛', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = createBridge(manager);
    manager.setAllTilesDynamic(tiles, true);
    const initialMetrics = stepUntilSleepingWithMetrics(manager, tiles, 20, 120);
    const initialMotion = getMotionSummary(tiles);
    assert(tiles.every(function (tile) {
      return tile.body.sleepState === CANNON.Body.SLEEPING;
    }), '飞桥开启重力 20s 后仍未稳定；最大线/角速度=' +
      initialMotion.maxLinear.toFixed(5) + 'dm/s / ' + initialMotion.maxAngular.toFixed(5) +
      'rad/s；门禁=' + getSettlementDiagnostics(manager, tiles));

    shakeDeterministically(manager, tiles);
    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 10, 120);
    const motion = getMotionSummary(tiles);
    assert(motion.awake === 0,
      '飞桥微震 10s 后仍有 ' + motion.awake + ' 张牌未休眠；最大线/角速度=' +
      motion.maxLinear.toFixed(5) + 'dm/s / ' + motion.maxAngular.toFixed(5) +
      'rad/s；门禁=' + getSettlementDiagnostics(manager, tiles));
    assert(metrics.seconds <= 4, '飞桥微震后停止过慢：' + metrics.seconds.toFixed(2) + 's');
    assert(metrics.maxLowEnergyDrift <= window.MJM.TILE_PHYSICS.settleMaxPositionDriftDm * 1.1,
      '飞桥微震后的低能量阶段仍在爬移：' + metrics.maxLowEnergyDrift.toFixed(5) + 'dm');
    assert(metrics.maxLowEnergyAngle <= window.MJM.TILE_PHYSICS.settleMaxAngleDriftRad * 1.1,
      '飞桥微震后的低能量阶段仍在转动：' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad');
    return '初始 ' + initialMetrics.seconds.toFixed(2) + 's 稳定；微震后 ' +
      metrics.seconds.toFixed(2) + 's 重新休眠；低能量最大位移/转角 ' +
      metrics.maxLowEnergyDrift.toFixed(5) + 'dm / ' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad';
  });

  test('跨海悬臂飞桥撞击后能够收敛', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = createBridge(manager);
    manager.setAllTilesDynamic(tiles, true);
    const initialMetrics = stepUntilSleepingWithMetrics(manager, tiles, 20, 120);
    assert(tiles.every(function (tile) {
      return tile.body.sleepState === CANNON.Body.SLEEPING;
    }), '飞桥撞击测试的初始倒塌 20s 后仍未结束；门禁=' + getSettlementDiagnostics(manager, tiles));

    const impacted = tiles[12];
    manager.tilePhysics.resetBodySettlement(impacted.body);
    impacted.body.applyImpulse(
      new CANNON.Vec3(impacted.body.mass * 1.8, impacted.body.mass * 0.4, impacted.body.mass * 0.5),
      new CANNON.Vec3(0, 0.04, 0)
    );
    impacted.body.wakeUp();
    const metrics = stepUntilSleepingWithMetrics(manager, tiles, 10, 120);
    const motion = getMotionSummary(tiles);
    assert(motion.awake === 0,
      '飞桥撞击 10s 后仍有 ' + motion.awake + ' 张牌未休眠；最大线/角速度=' +
      motion.maxLinear.toFixed(5) + 'dm/s / ' + motion.maxAngular.toFixed(5) +
      'rad/s；门禁=' + getSettlementDiagnostics(manager, tiles));
    assert(metrics.seconds <= 5, '飞桥撞击后停止过慢：' + metrics.seconds.toFixed(2) + 's');
    assert(metrics.maxLowEnergyDrift <= window.MJM.TILE_PHYSICS.settleMaxPositionDriftDm * 1.1,
      '飞桥撞击后的低能量阶段仍在爬移：' + metrics.maxLowEnergyDrift.toFixed(5) + 'dm');
    assert(metrics.maxLowEnergyAngle <= window.MJM.TILE_PHYSICS.settleMaxAngleDriftRad * 1.1,
      '飞桥撞击后的低能量阶段仍在转动：' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad');
    return '初始 ' + initialMetrics.seconds.toFixed(2) + 's 稳定；撞击后 ' +
      metrics.seconds.toFixed(2) + 's 全部休眠；低能量最大位移/转角 ' +
      metrics.maxLowEnergyDrift.toFixed(5) + 'dm / ' + metrics.maxLowEnergyAngle.toFixed(5) + 'rad';
  });

  observation('多米诺连续传播（后续碰撞体专项）', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [];
    for (let i = 0; i < 5; i++) {
      tiles.push(createTile(manager, { y: 1.6, z: i * 2.4 }));
    }
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 0.1, 120);
    manager.pushTile(tiles[0]);

    const maxTilts = tiles.map(function () { return 0; });
    for (let i = 0; i < 240; i++) {
      manager.step({ remove: function () {} }, tiles, 1 / 120);
      tiles.forEach(function (tile, index) {
        const q = tile.body.quaternion;
        maxTilts[index] = Math.max(maxTilts[index], Math.sqrt(q.x * q.x + q.z * q.z));
      });
    }

    return '当前 Box 碰撞体各牌最大倾斜量 ' + maxTilts.map(v => v.toFixed(3)).join(' / ') +
      '；不作为基础质量/重力验收项';
  });

  test('28 张双层牌山稳定', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [];
    [-5.2, 5.2].forEach(function (z) {
      for (let c = -3; c <= 3; c++) {
        tiles.push(createTile(manager, { x: c * 2.45, y: 0.8, z: z, quaternion: flatQuaternion(), pose: 'flat' }));
        tiles.push(createTile(manager, { x: c * 2.45, y: 2.4, z: z, quaternion: flatQuaternion(), pose: 'flat' }));
      }
    });
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 2, 60);

    const maxVerticalError = Math.max.apply(null, tiles.map(function (tile, index) {
      const expected = index % 2 === 0 ? 0.8 : 2.4;
      return Math.abs(tile.mesh.position.y - expected);
    }));
    assert(maxVerticalError < 0.12, '牌山最大高度误差=' + maxVerticalError.toFixed(4) + 'cm');
    return '最大高度误差 ' + maxVerticalError.toFixed(4) + 'cm';
  });

  test('136 张平放牌性能与稳定性冒烟', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [];
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 17; column++) {
        tiles.push(createTile(manager, {
          x: (column - 8) * 2.5,
          y: 0.8,
          z: (row - 3.5) * 3.3,
          quaternion: flatQuaternion(),
          pose: 'flat'
        }));
      }
    }
    manager.setAllTilesDynamic(tiles, true);
    const startedAt = performance.now();
    step(manager, tiles, 1, 60);
    const elapsedMs = performance.now() - startedAt;
    const invalid = tiles.some(function (tile) {
      return !Number.isFinite(tile.body.position.x) ||
        !Number.isFinite(tile.body.position.y) ||
        !Number.isFinite(tile.body.position.z) ||
        Math.abs(tile.mesh.position.y - 0.8) >= 0.12;
    });
    assert(!invalid, '存在位置异常或高度漂移的麻将');
    return '1s 物理模拟耗时 ' + elapsedMs.toFixed(1) + 'ms；位置稳定';
  });

  test('稳定计时按实际子步累计，完整观察后才休眠', function () {
    [30, 60, 120].forEach(function (fps) {
      const manager = new window.MJM.PhysicsManager();
      const tile = createTile(manager);
      manager.setAllTilesDynamic([tile], true);
      let firstCandidateTime = null;
      let elapsed = 0;
      let slept = false;
      for (let i = 0; i < fps * 2; i++) {
        manager.step({ remove: function () {} }, [tile], 1 / fps);
        elapsed += 1 / fps;
        assert(closeTo(manager.tilePhysics.simulationTime, elapsed, 1e-9),
          fps + 'Hz 下稳定时钟与实际子步不一致');
        const state = manager.tilePhysics.settleState.get(tile.body);
        if (firstCandidateTime === null && state.stableSince !== null) {
          firstCandidateTime = state.stableSince;
        }
        if (tile.body.sleepState === CANNON.Body.SLEEPING) {
          assert(firstCandidateTime !== null, '未经过观察窗口就休眠');
          assert(elapsed - firstCandidateTime + 1e-9 >= window.MJM.TILE_PHYSICS.settleTimeLimit,
            '休眠观察窗口短于配置的实际秒数');
          slept = true;
          break;
        }
      }
      assert(slept, fps + 'Hz 下单牌未能稳定');
      const timeBeforePause = manager.tilePhysics.simulationTime;
      manager.step({ remove: function () {} }, [tile], 0);
      assert(manager.tilePhysics.simulationTime === timeBeforePause, '无子步时计时仍在推进');
    });
    return '30/60/120Hz 计时一致；休眠前完成真实观察窗口';
  });

  test('真实球碰撞能够在求解前唤醒整组休眠牌', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [
      createTile(manager, { y: 0.8, quaternion: flatQuaternion() }),
      createTile(manager, { y: 2.4, quaternion: flatQuaternion() })
    ];
    manager.setAllTilesDynamic(tiles, true);
    // 等待到普通接触缓存早已过期，验证入睡时的岛仍可用于唤醒。
    step(manager, tiles, 2, 120);
    assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.SLEEPING), '初始牌堆未休眠');
    const anchors = tiles.map(tile => tile.body.position.clone());
    const ball = new CANNON.Body({
      mass: window.MJM.TILE_PHYSICS.massKg * 14,
      material: manager.matMahjong,
      shape: new CANNON.Sphere(manager.renderToPhysicsLength(1.6))
    });
    ball.position.set(0, 0.16, -0.8);
    ball.velocity.set(0, 0, manager.renderToPhysicsLength(58));
    manager.world.addBody(ball);

    let collisionSolved = false;
    const originalSolve = manager.world.solver.solve;
    manager.world.solver.solve = function (dt, world) {
      if (!collisionSolved && world.contacts.some(contact =>
        (contact.bi === ball && contact.bj === tiles[0].body) ||
        (contact.bj === ball && contact.bi === tiles[0].body))) {
        assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.AWAKE),
          '球撞击时仍有牌以休眠状态参与求解');
        collisionSolved = true;
      }
      return originalSolve.call(this, dt, world);
    };
    step(manager, tiles, 0.5, 120);
    assert(collisionSolved, '球未实际接触目标牌');
    assert(tiles.some((tile, index) => tile.body.position.distanceTo(anchors[index]) > 0.02),
      '球撞击后牌堆没有实际移动');
    manager.world.removeBody(ball);
    step(manager, tiles, 6, 120);
    assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.SLEEPING), '球撞击后未重新稳定');
    return '球实际碰撞、求解前整岛唤醒、牌堆移动并重新休眠';
  });

  test('移除已休眠底牌后上层重新下落，远处牌保持休眠', function () {
    const manager = new window.MJM.PhysicsManager();
    const bottom = createTile(manager, { y: 0.8, quaternion: flatQuaternion() });
    const top = createTile(manager, { y: 2.4, quaternion: flatQuaternion() });
    const remote = createTile(manager, { x: 20, y: 0.8, quaternion: flatQuaternion() });
    const tiles = [bottom, top, remote];
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 2, 120);
    assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.SLEEPING), '初始牌堆未休眠');
    manager.removeBody(bottom.body);
    assert(top.body.sleepState === CANNON.Body.AWAKE, '失去底牌后上层未立即唤醒');
    assert(remote.body.sleepState === CANNON.Body.SLEEPING, '移除支撑错误地唤醒了无关牌');
    step(manager, [top, remote], 2, 120);
    assert(Math.abs(top.mesh.position.y - 0.8) < 0.08, '上层仍悬空，未落到桌面');
    assert(top.body.sleepState === CANNON.Body.SLEEPING, '落桌后没有重新稳定');
    return '上层落桌至约 0.8cm 并再次休眠；无关牌未唤醒';
  });

  test('主动推牌立即唤醒整组，模式切换不保留旧休眠岛', function () {
    const manager = new window.MJM.PhysicsManager();
    const tiles = [
      createTile(manager, { y: 0.8, quaternion: flatQuaternion() }),
      createTile(manager, { y: 2.4, quaternion: flatQuaternion() })
    ];
    manager.setAllTilesDynamic(tiles, true);
    step(manager, tiles, 2, 120);
    assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.SLEEPING), '初始牌堆未休眠');
    manager.pushTile(tiles[1]);
    assert(tiles.every(tile => tile.body.sleepState === CANNON.Body.AWAKE), '推牌没有立即唤醒整岛');
    assert(tiles[1].body.velocity.norm() > 0, '整岛唤醒清掉了已施加冲量');
    manager.setAllTilesDynamic(tiles, false);
    manager.setAllTilesDynamic(tiles, true);
    assert(manager.tilePhysics.simulationTime === 0, '新一轮模拟没有重置稳定时钟');
    assert(tiles.every(tile => !manager.tilePhysics.sleepingIslands.has(tile.body)), '模式切换残留旧岛');
    return '施力后同步唤醒且保留冲量；模式切换清理旧状态';
  });

  const tests = results.filter(item => item.pass !== null);
  const warnings = results.filter(item => item.pass === null);
  const passed = tests.filter(item => item.pass).length;
  const summary = document.getElementById('summary');
  summary.textContent = '通过 ' + passed + ' / ' + tests.length +
    (warnings.length ? '；已记录 ' + warnings.length + ' 项后续边界' : '');
  summary.dataset.passed = String(passed);
  summary.dataset.total = String(tests.length);

  const list = document.getElementById('results');
  results.forEach(function (result) {
    const item = document.createElement('li');
    item.className = result.pass === null ? 'warn' : (result.pass ? 'pass' : 'fail');
    item.textContent = (result.pass === null ? '边界：' : (result.pass ? '通过：' : '失败：')) +
      result.name + ' — ' + result.detail;
    list.appendChild(item);
  });
})();
