/**
 * @file 经典搭建图纸模块 (支持本地 file:// 双击免服务器运行)
 * @description 提供万里长城、金字塔、多米诺回字阵、凯旋拱门与四方叠叠宝塔等 5 套预设图纸结构
 */

window.MJM = window.MJM || {};

(function (MJM) {
  /**
   * 经典图纸生成函数字典
   * @type {Object<string, function(function(string, number, number, number, string, number): void): void>}
   */
  const BLUEPRINTS = {
    /**
     * 万里长城（城墙与烽火台）
     * @param {function} spawnDirect 生成麻将牌的回调函数
     */
    wall: (spawnDirect) => {
      let idx = 0;
      // 底层长城城基
      for (let i = -3.5; i <= 3.5; i++) {
        const tileId = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId, i * 2.5, 0.8, 0, 'flat', 0);
      }
      // 中层城垛错缝
      for (let i = -3; i <= 3; i++) {
        const tileId = MJM.TILE_DEFINITIONS[idx++ % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId, i * 2.5, 2.4, 0, 'flat', 0);
      }
      // 两翼立式烽火台
      spawnDirect('zi_zhong', -9.0, 4.0, 0, 'standing', 0);
      spawnDirect('zi_fa', 9.0, 4.0, 0, 'standing', 0);
    },

    /**
     * 三阶金字塔
     * @param {function} spawnDirect 生成麻将牌的回调函数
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
     * 多米诺回字阵
     * @param {function} spawnDirect 生成麻将牌的回调函数
     */
    domino: (spawnDirect) => {
      const list = [];
      for (let x = -8; x <= 8; x += 1.8) list.push({ x: x, z: -6, rot: 1 });
      for (let z = -4; z <= 6; z += 1.8) list.push({ x: 8, z: z, rot: 0 });
      for (let x = 6.2; x >= -4; x -= 1.8) list.push({ x: x, z: 6, rot: 1 });
      for (let z = 4.2; z >= -1; z -= 1.8) list.push({ x: -4, z: z, rot: 0 });

      list.forEach((pt, i) => {
        const tileId = MJM.TILE_DEFINITIONS[i % MJM.TILE_DEFINITIONS.length].id;
        spawnDirect(tileId, pt.x, 1.6, pt.z, 'standing', pt.rot);
      });
    },

    /**
     * 凯旋拱门
     * @param {function} spawnDirect 生成麻将牌的回调函数
     */
    arch: (spawnDirect) => {
      spawnDirect('wan_1', -3.2, 1.6, 0, 'standing', 0);
      spawnDirect('wan_2', -3.2, 4.8, 0, 'standing', 0);
      spawnDirect('wan_8', 3.2, 1.6, 0, 'standing', 0);
      spawnDirect('wan_9', 3.2, 4.8, 0, 'standing', 0);
      spawnDirect('zi_zhong', 0, 7.2, 0, 'flat', 1);
      spawnDirect('zi_fa', 0, 8.8, 0, 'flat', 1);
    },

    /**
     * 四方叠叠宝塔
     * @param {function} spawnDirect 生成麻将牌的回调函数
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
