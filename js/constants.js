/**
 * @file 常量与游戏全局状态模块 (支持本地 file:// 双击免服务器运行)
 * @description 定义 34 种标准麻将牌型数据字典、全局游戏状态与牌库容量管理逻辑
 */

window.MJM = window.MJM || {};

(function (MJM) {
  /**
   * 麻将牌真实物理档案。
   * 渲染场景以厘米为单位，Cannon 世界以分米为单位。
   * 尺寸、质量和重力属于物理基线，不作为手感调节项。
   */
  const TILE_PHYSICS = Object.freeze({
    renderUnitsPerDecimeter: 10,
    widthRender: 2.4,
    heightRender: 3.2,
    depthRender: 1.6,
    massKg: 0.018,
    gravityDmPerSec2: 98.1,
    fixedTimeStep: 1 / 120,
    maxSubSteps: 8,
    maxFrameDelta: 0.05,
    linearDamping: 0.08,
    angularDamping: 0.26,
    // world 关闭自动入睡；保留 Cannon 的碰撞唤醒速度阈值。
    sleepSpeedLimit: 0.03,
    sleepTimeLimit: 0.25,
    // 速度门只排除剧烈运动；持续运动与高频抖动由下方位姿窗口区分。
    settleLinearSpeedLimit: 0.15,
    settleAngularSpeedLimit: 0.80,
    // 使用真实子步秒数，保留原来约 175ms 的观察窗口和 50ms 的阻尼等待。
    // 旧值 0.35/0.10 受 Cannon world.time 双倍累计影响，实际时长只有一半。
    settleTimeLimit: 0.175,
    settleDampingDelay: 0.05,
    settleLinearVelocityScale: 0.18,
    settleAngularVelocityScale: 0.12,
    settleMaxPositionDriftDm: 0.008,
    settleMaxAngleDriftRad: 0.030,
    settleSupportNormalMinY: 0.35,
    // 按实际时间保留 75ms 接触滞回，容忍 Box 边缘接触在相邻子步间短暂消失，
    // 避免稀疏悬臂链因单帧接触闪断反复拆岛。真实脱离超过此时间仍会重新分岛。
    settleContactGraceTime: 0.075,
    tileTileFriction: 0.28,
    tileTileRestitution: 0.02,
    tileFeltFriction: 0.48,
    tileFeltRestitution: 0.0,
    contactEquationStiffness: 1e7,
    contactEquationRelaxation: 6,
    frictionEquationStiffness: 1e7,
    frictionEquationRelaxation: 6,
    pushDeltaVelocityDmPerSec: 6.0,
    pushRelativeHeightDm: 0.10
  });

  /**
   * 34 种标准中国麻将牌型基准定义（每副 136 张）
   * @type {Array<{id: string, name: string, type: 'wan'|'tong'|'tiao'|'zi', baseCount: number}>}
   */
  const TILE_DEFINITIONS = [
    // 万字 (36张/副)
    { id: 'wan_1', name: '一万', type: 'wan', baseCount: 4 },
    { id: 'wan_2', name: '二万', type: 'wan', baseCount: 4 },
    { id: 'wan_3', name: '三万', type: 'wan', baseCount: 4 },
    { id: 'wan_4', name: '四万', type: 'wan', baseCount: 4 },
    { id: 'wan_5', name: '五万', type: 'wan', baseCount: 4 },
    { id: 'wan_6', name: '六万', type: 'wan', baseCount: 4 },
    { id: 'wan_7', name: '七万', type: 'wan', baseCount: 4 },
    { id: 'wan_8', name: '八万', type: 'wan', baseCount: 4 },
    { id: 'wan_9', name: '九万', type: 'wan', baseCount: 4 },
    // 筒子 (36张/副)
    { id: 'tong_1', name: '一筒', type: 'tong', baseCount: 4 },
    { id: 'tong_2', name: '二筒', type: 'tong', baseCount: 4 },
    { id: 'tong_3', name: '三筒', type: 'tong', baseCount: 4 },
    { id: 'tong_4', name: '四筒', type: 'tong', baseCount: 4 },
    { id: 'tong_5', name: '五筒', type: 'tong', baseCount: 4 },
    { id: 'tong_6', name: '六筒', type: 'tong', baseCount: 4 },
    { id: 'tong_7', name: '七筒', type: 'tong', baseCount: 4 },
    { id: 'tong_8', name: '八筒', type: 'tong', baseCount: 4 },
    { id: 'tong_9', name: '九筒', type: 'tong', baseCount: 4 },
    // 条子 (36张/副)
    { id: 'tiao_1', name: '一条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_2', name: '二条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_3', name: '三条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_4', name: '四条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_5', name: '五条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_6', name: '六条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_7', name: '七条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_8', name: '八条', type: 'tiao', baseCount: 4 },
    { id: 'tiao_9', name: '九条', type: 'tiao', baseCount: 4 },
    // 字牌 (28张/副)
    { id: 'zi_dong', name: '东风', type: 'zi', baseCount: 4 },
    { id: 'zi_nan',  name: '南风', type: 'zi', baseCount: 4 },
    { id: 'zi_xi',   name: '西风', type: 'zi', baseCount: 4 },
    { id: 'zi_bei',  name: '北风', type: 'zi', baseCount: 4 },
    { id: 'zi_zhong',name: '红中', type: 'zi', baseCount: 4 },
    { id: 'zi_fa',   name: '发财', type: 'zi', baseCount: 4 },
    { id: 'zi_bai',  name: '白板', type: 'zi', baseCount: 4 },
  ];

  /**
   * 游戏核心全局状态
   */
  const GameState = {
    deckCount: 1,           // 默认 1 副牌 (136张)
    inventory: {},          // 每种牌型当前可用库存数量
    placedTiles: [],        // 场景中已放置的所有麻将记录对象
    selectedTileId: 'wan_1',// 当前选定的准备放置牌型 ID (默认一万)
    currentPose: 'flat',    // 当前摆放姿态: 'flat' (平放) | 'back' (背放) | 'standing' (竖立) | 'side' (侧立)
    rotationYSteps: 0,      // 绕 Y 轴 90° 旋转步数 (0~3)
    heightOffset: 0,        // 悬浮离地微调高度偏移
    isPhysicsRunning: false,// 物理引擎是否处于自由动态模拟状态
    activeTool: 'place',    // 当前激活的工具: 'place' | 'shoot' | 'explode'
    currentTheme: 'green',  // 当前选定的积木放置样式主题: 'green' | 'blue' | 'gold' | 'transparent'
    undoStack: [],          // 操作历史撤销栈
  };

  /**
   * 根据指定的牌副数初始化/更新牌库库存容量
   * @param {number} [deckNum=1] 牌副数（支持 1~4 副）
   * @returns {void}
   */
  function initInventoryWithDeck(deckNum = 1) {
    GameState.deckCount = deckNum;
    TILE_DEFINITIONS.forEach(def => {
      const placedCount = GameState.placedTiles.filter(t => t.tileId === def.id).length;
      const totalCap = def.baseCount * deckNum;
      GameState.inventory[def.id] = Math.max(0, totalCap - placedCount);
    });
    const countEl = document.getElementById('total-inventory-count');
    if (countEl) {
      countEl.textContent = 136 * deckNum;
    }
  }

  // 默认立即执行一次初始化（装载 1 副 136 张库存）
  initInventoryWithDeck(1);

  // 挂载到全局命名空间
  MJM.TILE_DEFINITIONS = TILE_DEFINITIONS;
  MJM.TILE_PHYSICS = TILE_PHYSICS;
  MJM.GameState = GameState;
  MJM.initInventoryWithDeck = initInventoryWithDeck;

})(window.MJM);
