// 紹介文。採決の画面の下に置く（.scratch/launch/site-spec.md の R13・R14）。
import { DAILY_VOTES, MAX_PROPOSITION_LENGTH } from "@magi/core";

import { CONTACT_URL } from "../src/site.ts";

import styles from "./about.module.css";

export function About() {
  return (
    <>
      <section className={styles.section}>
        <h2>MAGI とは</h2>
        <p>
          迷っていることを 1 文で書くと、3
          つのユニットが別々の視点から採点し、可決か否決かを言い切る道具です。買い物や働き方から、技術の選定まで使えます。
        </p>
        <ol>
          <li>
            「今の状態を変えて、1 つのことをするか」を 1 文で書く（例: 毎朝 30
            分のランニングを習慣にする）
          </li>
          <li>「A か B か」で迷っているなら、第一候補を「A にする」の形で書く</li>
          <li>各ユニットの採点と理由を読む。付帯条件があれば、可決はそれを守る前提の結果です</li>
        </ol>
      </section>

      <section className={styles.section}>
        <h2>よくある質問</h2>
        <dl>
          <dt>お金や登録は要りますか？</dt>
          <dd>どちらも要りません。広告もありません。</dd>
          <dt>何回使えますか？</dt>
          <dd>
            1 人 1 日 {DAILY_VOTES.perVisitor} 回、サイト全体で 1 日 {DAILY_VOTES.site}{" "}
            回までです。日本時間の 0 時に戻ります。採点に失敗した回も数えます。議案は{" "}
            {MAX_PROPOSITION_LENGTH} 文字までです。
          </dd>
          <dt>書いた議案はどうなりますか？</dt>
          <dd>
            採点のために Google の Gemini API に送ります。このサイトには保存しません。Google
            は製品の改善には使いませんが、不正利用を見つけるために一定期間記録します（
            <a href="https://ai.google.dev/gemini-api/terms">Gemini API の規約</a>）。
          </dd>
          <dt>ほかに記録するものはありますか？</dt>
          <dd>
            回数を数えるために、IP
            アドレスを元に戻せない値に変えて記録し、日が替わったら消します。IP
            アドレスそのものは、このサイトの記録には残しません。
          </dd>
          <dt>結果は信じてよいですか？</dt>
          <dd>
            AI の採点なので、間違えることも、同じ議案で結果が変わることもあります。考える材料の 1
            つとして使ってください。健康・法律・お金の大事な判断は、専門家に相談してください。
          </dd>
        </dl>
      </section>

      <footer className={styles.footer}>
        <p>
          個人が作った非公式のファン作品です。株式会社カラーおよび『エヴァンゲリオン』シリーズの権利者とは関係ありません。
        </p>
        <p>
          ご連絡は <a href={CONTACT_URL}>GitHub の Issues</a> へお願いします。
        </p>
      </footer>
    </>
  );
}
