/**
 * @file 经典搭建图纸模块 (支持本地 file:// 双击免服务器运行)
 * @description 提供经典对开牌山、三阶金字塔、多米诺回字阵、东方飞檐牌楼与四方叠叠宝塔等 5 套预设图纸结构
 */

window.MJM = window.MJM || {};

(function (MJM) {
  /**
   * 经典图纸生成函数字典
   * @type {Object<string, function(function(string, number, number, number, string, number=, string=): void): void>}
   */
  const BLUEPRINTS = {
    /**
     * 经典对开牌山（麻将桌标准开局南北对家双层长龙牌墩，共28张）
     * @param {function(string, number, number, number, string, number=, string=): void} spawnDirect 生成麻将牌的回调函数
     * @returns {void}
     * @throws {never} 内部计算坐标并直接调用生成回调
     */
    mahjong_wall: (spawnDirect) => {
      let idx = 0;
      // 南侧对家牌山 (7墩，共14张)
      for (let c = -3; c <= 3; c++) {
        const x = c * 2.45;
        const tileId1 = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        const tileId2 = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId1, x, 0.8, 5.2, 'flat', 0);
        spawnDirect(tileId2, x, 2.4, 5.2, 'flat', 0);
      }
      // 北侧对家牌山 (7墩，共14张)
      for (let c = -3; c <= 3; c++) {
        const x = c * 2.45;
        const tileId1 = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        const tileId2 = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId1, x, 0.8, -5.2, 'flat', 0);
        spawnDirect(tileId2, x, 2.4, -5.2, 'flat', 0);
      }
    },

    /**
     * 三阶金字塔
     * @param {function(string, number, number, number, string, number=, string=): void} spawnDirect 生成麻将牌的回调函数
     * @returns {void}
     * @throws {never} 内部计算坐标并直接调用生成回调
     */
    pyramid: (spawnDirect) => {
      let idx = 0;
      // 底层 3x3
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          const tileId = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
          spawnDirect(tileId, c * 2.5, 0.8, r * 3.3, 'flat', 0);
        }
      }
      // 中层 2x2
      for (let r = -0.5; r <= 0.5; r++) {
        for (let c = -0.5; c <= 0.5; c++) {
          const tileId = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
          spawnDirect(tileId, c * 2.5, 2.4, r * 3.3, 'flat', 0);
        }
      }
      // 顶层 1x1
      spawnDirect('zi_zhong', 0, 4.0, 0, 'flat', 0);
    },

    /**
     * 多米诺回字阵（零挤压穿模、严谨 45° 斜向转弯与等间距回环多米诺，共29张）
     * @param {function(string, number, number, number, string, number=, string=): void} spawnDirect 生成麻将牌的回调函数
     * @returns {void}
     * @throws {never} 内部计算坐标并直接调用生成回调
     */
    domino: (spawnDirect) => {
      const list = [];
      const s = 2.4;

      // 1. 顶边外层（从左至右，前进方向 +X，牌面朝向 +X -> rot = 1）
      for (let x = -7.2; x <= 4.81; x += s) {
        list.push({ x: Number(x.toFixed(2)), z: -7.2, rot: 1 });
      }

      // 2. 右上转角（45° 斜角过渡：从 +X 转向 +Z，牌面朝向 45° -> rot = 0.5）
      list.push({ x: 7.2, z: -7.2, rot: 0.5 });

      // 3. 右侧外层（从上至下，前进方向 +Z，牌面朝向 +Z -> rot = 0）
      for (let z = -4.8; z <= 4.81; z += s) {
        list.push({ x: 7.2, z: Number(z.toFixed(2)), rot: 0 });
      }

      // 4. 右下转角（315° / -45° 斜角过渡：从 +Z 转向 -X，牌面朝向 315° -> rot = 3.5）
      list.push({ x: 7.2, z: 7.2, rot: 3.5 });

      // 5. 底边外层（从右至左，前进方向 -X，牌面朝向 -X -> rot = 3）
      for (let x = 4.8; x >= -4.81; x -= s) {
        list.push({ x: Number(x.toFixed(2)), z: 7.2, rot: 3 });
      }

      // 6. 左下转角（225° 斜角过渡：从 -X 转向 -Z，牌面朝向 225° -> rot = 2.5）
      list.push({ x: -7.2, z: 7.2, rot: 2.5 });

      // 7. 左侧外层（从下至上，前进方向 -Z，牌面朝向 -Z -> rot = 2）
      for (let z = 4.8; z >= -0.01; z -= s) {
        list.push({ x: -7.2, z: Number(z.toFixed(2)), rot: 2 });
      }

      // 8. 左上内拐角（135° 斜角过渡：从 -Z 转向 +X，牌面朝向 135° -> rot = 1.5）
      list.push({ x: -7.2, z: -2.4, rot: 1.5 });

      // 9. 内圈水平段（前进方向 +X，牌面朝向 +X -> rot = 1）
      for (let x = -4.8; x <= 0.01; x += s) {
        list.push({ x: Number(x.toFixed(2)), z: -2.4, rot: 1 });
      }

      // 10. 内圈转角（45° 斜角过渡：从 +X 转向 +Z -> rot = 0.5）
      list.push({ x: 2.4, z: -2.4, rot: 0.5 });

      // 11. 内圈终点红心冲刺（前进方向 +Z -> rot = 0）
      list.push({ x: 2.4, z: 0.0, rot: 0 });
      list.push({ x: 2.4, z: 2.4, rot: 0 });

      list.forEach((pt, i) => {
        const tileId = MJM.TILE_DEFINITIONS[i % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId, pt.x, 1.6, pt.z, 'standing', pt.rot);
      });
    },

    /**
     * 跨海悬臂飞桥（双向三阶悬臂引桥与中央凌空合拢飞架，共16张）
     * @param {function(string, number, number, number, string, number=, string=): void} spawnDirect 生成麻将牌的回调函数
     * @returns {void}
     * @throws {never} 内部计算坐标并直接调用生成回调
     */
    bridge: (spawnDirect) => {
      let idx = 0;
      // 采用横向长边平放 (flat, rot=1，长向沿 X=3.2, 宽向沿 Z=2.4)
      // 1. 左侧三阶阶梯引桥 (每阶宽稳双拼，形成黄金 50% 结构重叠搭接)
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -4.8, 0.8, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -4.8, 0.8, 1.2, 'flat', 1);

      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -3.2, 2.4, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -3.2, 2.4, 1.2, 'flat', 1);

      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -1.6, 4.0, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -1.6, 4.0, 1.2, 'flat', 1);

      // 2. 右侧三阶阶梯引桥 (每阶宽稳双拼，形成黄金 50% 结构重叠搭接)
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 4.8, 0.8, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 4.8, 0.8, 1.2, 'flat', 1);

      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 3.2, 2.4, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 3.2, 2.4, 1.2, 'flat', 1);

      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 1.6, 4.0, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 1.6, 4.0, 1.2, 'flat', 1);

      // 3. 中央主跨桥面凌空合拢 (2 张平放横架在左右第3阶悬挑之上)
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 0, 5.6, -1.2, 'flat', 1);
      spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 0, 5.6, 1.2, 'flat', 1);

      // 4. 两端桥台压舱配重塔楼 (立放增加外侧下压力，物理力学极致平衡)
      spawnDirect('zi_zhong', -5.6, 3.2, 0, 'standing', 1);
      spawnDirect('zi_fa', 5.6, 3.2, 0, 'standing', 1);
    },

    /**
     * 四方叠叠宝塔
     * @param {function(string, number, number, number, string, number=, string=): void} spawnDirect 生成麻将牌的回调函数
     * @returns {void}
     * @throws {never} 内部计算坐标并直接调用生成回调
     */
    pagoda: (spawnDirect) => {
      let idx = 0;
      for (let layer = 0; layer < 6; layer++) {
        const y = 0.8 + layer * 1.6;
        const isEven = layer % 2 === 0;
        if (isEven) {
          spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, -1.3, y, 0, 'flat', 0);
          spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 1.3, y, 0, 'flat', 0);
        } else {
          spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 0, y, -1.5, 'flat', 1);
          spawnDirect(MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id, 0, y, 1.5, 'flat', 1);
        }
      }
    }
  };

  // 挂载到全局命名空间
  MJM.BLUEPRINTS = BLUEPRINTS;

})(window.MJM);
