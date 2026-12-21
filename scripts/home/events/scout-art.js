/** Owner-supplied sheets. Rectangles measured by an alpha scan; anchors are hip/hoof pixels. */
((root) => {
  // The eight fliers, by sheet. Erwin rides and has frames of his own.
  const SCOUTS = ["armin", "eren", "mikasa", "levi", "christa", "annie", "reiner", "hange"];
  const FRAMES = {
    erwin: {
      idle: [
        { rect: [11, 45, 61, 57], anchor: [30, 56], opaque: 1506 },
        { rect: [131, 45, 61, 57], anchor: [30, 56], opaque: 1520 },
        { rect: [251, 44, 60, 58], anchor: [30, 57], opaque: 1533 },
        { rect: [371, 45, 60, 57], anchor: [30, 56], opaque: 1502 },
      ],
      gallop: [
        { rect: [10, 285, 62, 51], anchor: [31, 50], opaque: 1479 },
        { rect: [130, 288, 64, 54], anchor: [32, 53], opaque: 1465 },
        { rect: [248, 289, 64, 52], anchor: [32, 51], opaque: 1465 },
        { rect: [370, 285, 62, 51], anchor: [31, 50], opaque: 1479 },
        { rect: [490, 288, 64, 54], anchor: [32, 53], opaque: 1465 },
        { rect: [608, 289, 64, 52], anchor: [32, 51], opaque: 1465 },
        { rect: [722, 291, 64, 53], anchor: [32, 52], opaque: 1498 },
      ],
    },
    armin: {
      idle: [
        { rect: [746, 51, 33, 51], anchor: [21, 33], opaque: 889, feet: 17 },
        { rect: [865, 51, 34, 51], anchor: [22, 33], opaque: 906, feet: 17 },
      ],
      stride: [{ rect: [601, 155, 50, 48], anchor: [37, 30], opaque: 938, feet: 17 }],
      air: [{ rect: [499, 143, 49, 50], anchor: [36, 27], opaque: 936, feet: 17 }],
      odm: [
        { rect: [124, 261, 82, 50], anchor: [65, 27], opaque: 1067, feet: 17 },
        { rect: [251, 266, 79, 50], anchor: [62, 27], opaque: 1062, feet: 17 },
        { rect: [364, 271, 73, 50], anchor: [56, 27], opaque: 1024, feet: 17 },
        { rect: [486, 272, 62, 48], anchor: [45, 25], opaque: 1058, feet: 17 },
        { rect: [738, 285, 50, 48], anchor: [33, 25], opaque: 993, feet: 17 },
      ],
      flare: [
        { rect: [15, 128, 66, 100], anchor: [35, 73], opaque: 1496, muzzle: [-11, -35], feet: 17 },
        { rect: [128, 123, 74, 106], anchor: [42, 78], opaque: 2510, muzzle: [-11, -35], feet: 17 },
        { rect: [241, 122, 96, 106], anchor: [49, 79], opaque: 4283, muzzle: [-11, -35], feet: 17 },
      ],
    },
    eren: {
      idle: [
        { rect: [749, 49, 26, 53], anchor: [16, 35], opaque: 768, feet: 17 },
        { rect: [869, 49, 26, 53], anchor: [16, 35], opaque: 776, feet: 17 },
      ],
      stride: [{ rect: [601, 152, 50, 51], anchor: [37, 33], opaque: 902, feet: 17 }],
      air: [{ rect: [501, 131, 53, 52], anchor: [39, 29], opaque: 916, feet: 17 }],
      odm: [
        { rect: [124, 259, 82, 52], anchor: [65, 29], opaque: 1017, feet: 17 },
        { rect: [252, 264, 78, 52], anchor: [61, 29], opaque: 968, feet: 17 },
        { rect: [364, 269, 73, 52], anchor: [56, 29], opaque: 928, feet: 17 },
        { rect: [486, 269, 62, 51], anchor: [45, 28], opaque: 949, feet: 17 },
        { rect: [729, 272, 50, 51], anchor: [33, 28], opaque: 883, feet: 17 },
      ],
    },
    mikasa: {
      idle: [
        { rect: [744, 50, 31, 52], anchor: [22, 34], opaque: 847, feet: 17 },
        { rect: [865, 50, 30, 52], anchor: [21, 34], opaque: 865, feet: 17 },
      ],
      stride: [{ rect: [601, 153, 52, 50], anchor: [37, 32], opaque: 953, feet: 17 }],
      air: [{ rect: [501, 132, 53, 51], anchor: [39, 28], opaque: 956, feet: 17 }],
      odm: [
        { rect: [124, 260, 82, 51], anchor: [65, 28], opaque: 1049, feet: 17 },
        { rect: [252, 265, 78, 51], anchor: [61, 28], opaque: 1001, feet: 17 },
        { rect: [364, 270, 73, 51], anchor: [56, 28], opaque: 958, feet: 17 },
        { rect: [486, 270, 62, 50], anchor: [45, 27], opaque: 1001, feet: 17 },
        { rect: [729, 273, 50, 50], anchor: [33, 27], opaque: 921, feet: 17 },
      ],
    },
    levi: {
      idle: [
        { rect: [746, 49, 56, 53], anchor: [22, 35], opaque: 1035, feet: 17 },
        { rect: [863, 46, 32, 56], anchor: [25, 38], opaque: 939, feet: 17 },
      ],
      stride: [{ rect: [601, 155, 50, 48], anchor: [37, 30], opaque: 931, feet: 17 }],
      air: [{ rect: [501, 133, 53, 50], anchor: [39, 27], opaque: 1016, feet: 17 }],
      odm: [
        { rect: [124, 261, 82, 50], anchor: [65, 27], opaque: 1115, feet: 17 },
        { rect: [252, 266, 78, 50], anchor: [61, 27], opaque: 1064, feet: 17 },
        { rect: [364, 271, 73, 50], anchor: [56, 27], opaque: 1025, feet: 17 },
        { rect: [486, 272, 62, 48], anchor: [45, 25], opaque: 1084, feet: 17 },
        { rect: [729, 276, 52, 47], anchor: [35, 24], opaque: 980, feet: 17 },
      ],
    },
  };
  FRAMES.christa = {
    idle: [
      { rect: [360, 151, 53, 52], anchor: [34, 34], opaque: 1114, feet: 17 },
      { rect: [499, 142, 49, 51], anchor: [32, 33], opaque: 978, feet: 17 },
    ],
    stride: [{ rect: [601, 150, 53, 51], anchor: [34, 33], opaque: 1052, feet: 17 }],
    air: [{ rect: [499, 142, 49, 51], anchor: [32, 33], opaque: 978, feet: 17 }],
    odm: [
      { rect: [124, 260, 82, 51], anchor: [65, 28], opaque: 1104, feet: 17 },
      { rect: [251, 265, 79, 51], anchor: [65, 28], opaque: 1091, feet: 17 },
      { rect: [364, 270, 73, 51], anchor: [56, 28], opaque: 1064, feet: 17 },
      { rect: [486, 271, 62, 49], anchor: [45, 26], opaque: 1093, feet: 17 },
      { rect: [731, 280, 53, 51], anchor: [33, 20], opaque: 1052, feet: 17 },
    ],
  };
  FRAMES.annie = {
    idle: [
      { rect: [368, 136, 31, 56], anchor: [20, 38], opaque: 894, feet: 17 },
      { rect: [528, 142, 35, 50], anchor: [23, 32], opaque: 865, feet: 17 },
    ],
    stride: [{ rect: [619, 150, 34, 50], anchor: [22, 32], opaque: 864, feet: 17 }],
    air: [{ rect: [528, 142, 35, 50], anchor: [23, 32], opaque: 865, feet: 17 }],
    odm: [
      { rect: [123, 261, 82, 50], anchor: [66, 27], opaque: 973, feet: 17 },
      { rect: [251, 266, 79, 50], anchor: [65, 27], opaque: 914, feet: 17 },
      { rect: [364, 271, 73, 50], anchor: [56, 27], opaque: 876, feet: 17 },
      { rect: [502, 270, 43, 50], anchor: [29, 27], opaque: 917, feet: 17 },
      { rect: [749, 283, 34, 50], anchor: [15, 17], opaque: 864, feet: 17 },
    ],
  };
  FRAMES.reiner = {
    idle: [
      { rect: [751, 48, 28, 54], anchor: [18, 36], opaque: 833, feet: 17 },
      { rect: [871, 47, 28, 55], anchor: [18, 37], opaque: 839, feet: 17 },
    ],
    stride: [{ rect: [601, 153, 50, 52], anchor: [32, 34], opaque: 912, feet: 17 }],
    air: [{ rect: [501, 142, 53, 52], anchor: [34, 34], opaque: 905, feet: 17 }],
    odm: [
      { rect: [124, 260, 82, 52], anchor: [65, 28], opaque: 1027, feet: 17 },
      { rect: [252, 265, 78, 52], anchor: [64, 28], opaque: 940, feet: 17 },
      { rect: [364, 271, 72, 52], anchor: [56, 27], opaque: 904, feet: 17 },
      { rect: [486, 270, 62, 51], anchor: [45, 27], opaque: 960, feet: 17 },
      { rect: [730, 273, 47, 51], anchor: [34, 27], opaque: 887, feet: 17 },
    ],
  };
  FRAMES.hange = {
    idle: [
      { rect: [746, 48, 37, 54], anchor: [24, 36], opaque: 835, feet: 17 },
      { rect: [866, 47, 37, 55], anchor: [24, 37], opaque: 877, feet: 17 },
    ],
    stride: [{ rect: [601, 152, 50, 51], anchor: [32, 33], opaque: 1013, feet: 17 }],
    air: [{ rect: [501, 130, 53, 53], anchor: [34, 35], opaque: 1099, feet: 17 }],
    odm: [
      { rect: [124, 258, 82, 53], anchor: [65, 30], opaque: 1194, feet: 17 },
      { rect: [252, 263, 78, 53], anchor: [64, 30], opaque: 1144, feet: 17 },
      { rect: [364, 268, 73, 53], anchor: [56, 30], opaque: 1098, feet: 17 },
      { rect: [486, 269, 62, 51], anchor: [45, 28], opaque: 1148, feet: 17 },
      { rect: [729, 273, 51, 50], anchor: [35, 27], opaque: 1037, feet: 17 },
    ],
  };
  // Every pose the simulation can ask for.
  const POSES = [
    "stand",
    "stand2",
    "stride",
    "air",
    "flareRaise",
    "flareAim",
    "flareFire",
    ...Array.from({ length: 5 }, (_, i) => `odm${i}`),
  ];
  const FLARE_FRAMES = { flareRaise: 0, flareAim: 1, flareFire: 2 };
  const scoutFrame = (name, pose) => {
    const f = FRAMES[name];
    if (!SCOUTS.includes(name) || !POSES.includes(pose) || (pose in FLARE_FRAMES && !f.flare))
      throw new Error(`Unknown scout frame ${name}/${pose}`);
    if (pose === "stand" || pose === "stand2") return f.idle[pose === "stand2" ? 1 : 0];
    if (pose === "stride") return f.stride[0];
    if (pose === "air") return f.air[0];
    if (pose in FLARE_FRAMES) return f.flare[FLARE_FRAMES[pose]];
    return f.odm[Number(pose.slice(3))];
  };
  const describe = (name, frame) => ({
    ...frame,
    name,
    w: frame.rect[2],
    h: frame.rect[3],
    ox: frame.anchor[0],
    oy: frame.anchor[1],
    facing: 1,
    muzzle: frame.muzzle ? [frame.muzzle[0], frame.muzzle[1]] : null,
  });
  root.WallBreachScoutArt = {
    SCOUTS,
    FRAMES,
    POSES,
    paintScout: (name, pose) => describe(name, scoutFrame(name, pose)),
    /** Erwin's gallop, frame `gait` of seven. */
    paintHorse: (gait = 0) => describe("erwin", FRAMES.erwin.gallop[gait % 7]),
    footOf: (frame) => frame.feet ?? frame.h - 1 - frame.oy,
    async load() {
      const entries = await Promise.all(
        ["erwin", ...SCOUTS].map(async (name) => {
          const image = new Image();
          image.src = `assets/random-events/scouts/${name}.png`;
          await image.decode();
          return [name, image];
        }),
      );
      return new Map(entries);
    },
  };
})(typeof window === "undefined" ? globalThis : window);
