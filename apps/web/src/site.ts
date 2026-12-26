// 公開サイトの名前・説明・場所。ページの情報（layout）・robots.txt・sitemap.xml で共有する。

export const SITE_TITLE = "MAGI | 迷っている判断を、3 つの視点で可決か否決か言い切る";
export const SITE_DESCRIPTION =
  "迷っていることを 1 文で書くと、効率・安全・熱意の 3 つの視点が別々に採点し、可決か否決かを理由つきで返します。無料、登録不要。個人が作った非公式のファン作品です。";

/** 公開先の URL。ビルドのときに環境変数 SITE_URL で渡す（GitHub Actions の変数）。無ければ手元の Worker の URL。 */
export const SITE_URL = new URL(process.env["SITE_URL"] || "http://localhost:8787");

/** 公開したコミット（site-spec の R16）。手元のビルドでは dev。 */
export const SITE_VERSION = process.env["GITHUB_SHA"]?.slice(0, 7) ?? "dev";

export const CONTACT_URL = "https://github.com/takiguchi-yu/magi/issues";
