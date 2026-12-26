// 画面と API で共有する上限。仕様は .scratch/launch/site-spec.md（R2・R3・R7）。

/** 議案の長さの上限。文字列の length（UTF-16）で数え、画面の maxLength と同じ数え方にする。 */
export const MAX_PROPOSITION_LENGTH = 200;

/** 公開サイトの 1 日の採決の上限。1 採決が約 $0.015 なので、サイト全体で 10 回なら月に約 $4.6。 */
export const DAILY_VOTES = { perVisitor: 3, site: 10 } as const;
