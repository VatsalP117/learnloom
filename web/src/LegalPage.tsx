import { useEffect, type ReactNode } from "react";
import "@fontsource-variable/geist/index.css";
import { appOrigin } from "./config";
import "./practice/loom.css";
import "./legal.css";

const EFFECTIVE_DATE = "January 2, 2027";

export default function LegalPage() {
  const isTerms = window.location.pathname === "/terms";

  useEffect(() => {
    document.title = `${isTerms ? "Terms of Service" : "Privacy Policy"} | Learnloom`;
  }, [isTerms]);

  return (
    <div className="loom">
      <header className="loom-bar">
        <a className="loom-logo" href="/">Learnloom</a>
        <nav aria-label="Main">
          <a href="/privacy" aria-current={isTerms ? undefined : "page"}>Privacy</a>
          <a href="/terms" aria-current={isTerms ? "page" : undefined}>Terms</a>
          <a href={`${appOrigin}/sign-in`}>Sign in</a>
        </nav>
      </header>
      <main className="loom-main">{isTerms ? <TermsContent /> : <PrivacyContent />}</main>
    </div>
  );
}

function PrivacyContent() {
  return (
    <article className="legal-document">
      <header className="legal-heading">
        <h1>Privacy Policy</h1>
        <span>Effective {EFFECTIVE_DATE}</span>
        <p>
          Learnloom is a personal learning service. This policy explains what
          information we handle, why we need it, and the choices you have.
        </p>
      </header>

      <LegalSection title="1. Information we collect">
        <p>We collect information in the following categories:</p>
        <ul>
          <li><strong>Account and opt-in information:</strong> your name, email address, authentication identifiers, and account status supplied through Clerk; or an email address you submit to follow a public subject.</li>
          <li><strong>Practice answers:</strong> what you write, how sure you say you are, how long you spend, and our check of your reasoning.</li>
          <li><strong>Answers from the front page:</strong> if you answer the question there before signing up, the answer and our check of it, with no name or email address attached.</li>
          <li><strong>Reading information:</strong> topics, questions, source URLs, learning preferences, schedules, lesson progress, retrieval responses, and publishing choices.</li>
          <li><strong>Content:</strong> generated lessons, public-site information, and messages you send to support.</li>
          <li><strong>Technical information:</strong> IP address, browser and device information, request logs, security events, and service-performance data.</li>
          <li><strong>Front page visits:</strong> the page address, the site that sent you, screen width, page speed, and random visitor and session codes kept in your browser. The visitor code changes every day. We record these with Iris, an analytics tool we run ourselves, without cookies, and only on our front page.</li>
          <li><strong>Delivery information:</strong> email-delivery status and related diagnostics when you choose email delivery.</li>
        </ul>
      </LegalSection>

      <LegalSection title="2. How we use information">
        <p>We use this information to provide and personalize Learnloom, create source-grounded lessons, check your answers, decide when a skill should come back, keep your learning history, deliver requested emails, publish content you deliberately make public, protect the service, respond to support requests, and meet legal obligations.</p>
        <p>We do not sell personal information, and Learnloom does not use your learning activity for third-party advertising. The answers you write in Practice are never published, never put in an email, and never sent to analytics tools.</p>
      </LegalSection>

      <LegalSection title="3. AI processing and source retrieval">
        <p>Learnloom sends relevant learning instructions, source material, and prior-learning context to configured AI model providers to generate lessons. When you use Practice, or answer the question on our front page, the answers you write are sent to them so we can check your reasoning. If you tell us you disagree with a result, a person at Learnloom reads that answer and your note. Source URLs may also be requested from third-party websites or search services. Do not submit confidential information that you do not want processed for these purposes.</p>
        <p>Learnloom may retrieve publicly accessible pages when a site does not publish a robots.txt file. We do not bypass authentication, paywalls, CAPTCHA challenges, or other technical access controls. Public availability does not give Learnloom ownership of source material or permission to republish it without limit.</p>
        <p>Generated material can be incomplete or incorrect. You should review important claims and follow the attached sources.</p>
      </LegalSection>

      <LegalSection title="4. Service providers">
        <p>We use trusted service providers to operate Learnloom, including Clerk for identity, hosting and database providers, object storage, AI model providers, source-discovery services, and Resend for email delivery. If you paid for a plan before the free beta, Dodo Payments handled that payment and keeps its own records of it. They process information under their own contractual and security obligations.</p>
      </LegalSection>

      <LegalSection title="5. Public publishing">
        <p>Your account, practice and reading are private by default. If you make your public site, a subject, or a lesson public, the selected content can be viewed by anyone and may be indexed, copied, or shared outside Learnloom. You can change future visibility, but copies already made by others may remain.</p>
      </LegalSection>

      <LegalSection title="6. Retention and deletion">
        <p>If you answer the question on our front page and do not make an account, we delete that answer after 7 days. We keep it under a one-way code, and only the link in your browser can move it into an account. To stop abuse we also count recent answers by a one-way code made from your IP address. That count is not stored with your answer.</p>
        <p>We retain account information and learning content while your account is active. After a verified deletion, Learnloom disables access immediately, removes stored lesson files, and erases active database learning content. We retain a one-way identity tombstone to prevent stale identity events from recreating the account and a minimal erasure receipt for up to 400 days. Provider backups, security logs, or records required by law may persist for their limited retention periods before expiring.</p>
      </LegalSection>

      <LegalSection title="7. Security">
        <p>We use administrative, technical, and organizational safeguards designed to protect your information, including authenticated access controls, encrypted transport, signed webhooks, and restricted service credentials. No online service can guarantee absolute security.</p>
      </LegalSection>

      <LegalSection title="8. Your choices and rights">
        <p>You can update learning and publishing settings in Learnloom, stop email delivery, make eligible content private, or request access, correction, export, or deletion of personal information. Rights vary by location, and we may need to verify your identity before fulfilling a request.</p>
      </LegalSection>

      <LegalSection title="9. Children">
        <p>Learnloom is not directed to children under 13, or under the minimum age required by local law. We do not knowingly collect personal information from children below that age.</p>
      </LegalSection>

      <LegalSection title="10. International processing">
        <p>Learnloom and its providers may process information in countries other than your own. Where required, we use appropriate safeguards for international transfers.</p>
      </LegalSection>

      <LegalSection title="11. Changes and contact">
        <p>We may update this policy as Learnloom evolves. We will revise the effective date and provide additional notice when a material change requires it.</p>
        <p>Questions or privacy requests can be sent to <a href="mailto:support@learnloom.blog">support@learnloom.blog</a>.</p>
      </LegalSection>
    </article>
  );
}

function TermsContent() {
  return (
    <article className="legal-document">
      <header className="legal-heading">
        <h1>Terms of Service</h1>
        <span>Effective {EFFECTIVE_DATE}</span>
        <p>
          These terms govern your access to Learnloom. By creating an account
          or using the service, you agree to them.
        </p>
      </header>

      <LegalSection title="1. Eligibility and accounts">
        <p>You must be at least 13 years old and legally able to enter into these terms. If local law requires a higher age, that higher age applies. You are responsible for accurate account information, safeguarding access to your account, and activity performed through it.</p>
      </LegalSection>

      <LegalSection title="2. The service">
        <p>Learnloom retrieves sources you select or discover, uses automated systems to produce learning material, keeps your lessons and answers, and can deliver or publish content according to your settings. Features may change as the service develops.</p>
      </LegalSection>

      <LegalSection title="3. Acceptable use">
        <p>You may not use Learnloom to violate law or another person’s rights; access accounts or systems without authorization; distribute malware or harmful code; interfere with service operation; evade limits or security controls; generate unlawful, abusive, or deceptive material; or submit content you do not have the right to use.</p>
      </LegalSection>

      <LegalSection title="4. Your content and instructions">
        <p>You retain your rights in content and instructions you submit. You give Learnloom a limited permission to host, copy, process, retrieve, transform, deliver, and publish that material only as needed to operate the service and honor your settings.</p>
        <p>You are responsible for the sources you select, your right to use submitted material, and the decision to publish generated content.</p>
      </LegalSection>

      <LegalSection title="5. Generated content">
        <p>AI-generated lessons, and our checks of your answers, may contain errors, omissions, or outdated information. They are learning aids, not professional medical, legal, financial, or other regulated advice. Review important claims, consult the cited sources, and use qualified professionals when appropriate.</p>
      </LegalSection>

      <LegalSection title="6. Third-party services and sources">
        <p>Learnloom relies on third-party identity, hosting, email, search, storage, source, and AI services. External websites and source material are controlled by their respective owners and may have separate terms. We are not responsible for third-party content or availability.</p>
        <p>Learnloom may retrieve publicly accessible source pages, including pages on sites that do not publish a robots.txt file, to produce attributed instructional synthesis. We do not bypass authentication, paywalls, CAPTCHA challenges, or other technical access controls, and retrieval does not grant us ownership or unrestricted republication rights. Source owners and rights holders can request review, correction, or removal at <a href="mailto:support@learnloom.blog">support@learnloom.blog</a>.</p>
      </LegalSection>

      <LegalSection title="7. Learnloom property">
        <p>Learnloom’s software, branding, interface, and service design are protected by applicable intellectual-property laws. These terms do not grant permission to copy, resell, reverse engineer, or create competing services from protected parts of Learnloom except where law expressly allows it.</p>
      </LegalSection>

      <LegalSection title="8. Suspension and termination">
        <p>You may stop using Learnloom or request account deletion at any time. We may restrict or terminate access when reasonably necessary to protect users or the service, respond to legal requirements, address material violations, or discontinue the service. Where practical, we will provide notice.</p>
      </LegalSection>

      <LegalSection title="9. Free beta">
        <p>Learnloom is free while it is in beta, and we do not ask for a card. There are limits on how much one account can use, and we may change them. If we ever charge for something, we will say so first, and nothing you already have will start costing money without your agreement.</p>
        <p>If you had a paid plan before the beta and think you were charged by mistake, write to <a href="mailto:support@learnloom.blog">support@learnloom.blog</a>.</p>
      </LegalSection>

      <LegalSection title="10. Service availability and disclaimers">
        <p>Learnloom is provided on an “as available” basis. To the extent permitted by law, we disclaim implied warranties of merchantability, fitness for a particular purpose, non-infringement, and uninterrupted or error-free operation. Nothing in these terms excludes rights that cannot legally be excluded.</p>
      </LegalSection>

      <LegalSection title="11. Limitation of liability">
        <p>To the extent permitted by law, Learnloom and its operators will not be liable for indirect, incidental, special, consequential, or punitive damages, or for lost data, profits, opportunities, or goodwill arising from use of the service. Any liability that cannot be excluded will be limited to the minimum amount permitted by law.</p>
      </LegalSection>

      <LegalSection title="12. Changes">
        <p>We may update these terms as Learnloom changes. We will revise the effective date and provide additional notice when required. Continued use after an update takes effect means you accept the revised terms.</p>
      </LegalSection>

      <LegalSection title="13. Contact">
        <p>Questions about these terms can be sent to <a href="mailto:support@learnloom.blog">support@learnloom.blog</a>.</p>
      </LegalSection>
    </article>
  );
}

function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
