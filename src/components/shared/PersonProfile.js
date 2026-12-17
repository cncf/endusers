import { useRef, useState } from 'react';
import { profileUrl, websiteUrl } from '@site/src/lib/profile-links.mjs';
import ProfileDialogShell, {
  ProfileHero,
  ProfileKicker,
  ProfileBody,
} from './ProfileDialogShell';
import styles from './PersonProfile.module.css';

const DEFAULT_KICKER = 'CNCF end-user community';

/**
 * Profile lightbox for one person, shared by every grid of people the site
 * renders (`CommunityPeople` for the TAB and CNCF staff, `UserGroupLeads` for
 * each user group). The person shape is the one both collectors publish
 * through scripts/lib/people-enrichment.mjs.
 *
 * @param {object} props
 * @param {object} props.person
 * @param {() => void} props.onClose
 * @param {React.RefObject} props.triggerRef
 * @param {string} [props.kicker] label above the name; defaults to the
 *   community-wide kicker the TAB grid has always shown
 */
export function PersonDialog({ person, onClose, triggerRef, kicker }) {
  const {
    name,
    company,
    role,
    image,
    bio,
    location,
    blog,
    github,
    linkedin,
    twitter,
  } = person;

  const links = [
    ['GitHub', profileUrl(github, 'github')],
    ['LinkedIn', profileUrl(linkedin, 'linkedin')],
    ['Twitter', profileUrl(twitter, 'twitter')],
    ['Website', websiteUrl(blog)],
  ].filter(([, href]) => href);

  return (
    <ProfileDialogShell
      onClose={onClose}
      triggerRef={triggerRef}
      labelledBy="profile-name"
      closeLabel={`Close ${name} profile`}
    >
      <ProfileHero>
        <img
          src={image}
          alt=""
          className={styles.profileImage}
          width="240"
          height="240"
        />
        <div className={styles.profileHeading}>
          <ProfileKicker>{kicker || DEFAULT_KICKER}</ProfileKicker>
          <h3 id="profile-name">{name}</h3>
          <p className={styles.profileRole}>
            {[role, company].filter(Boolean).join(' · ') || 'Community member'}
          </p>
          {location && <p className={styles.location}>{location}</p>}
        </div>
      </ProfileHero>
      <ProfileBody>
        {bio ? (
          <p className={styles.bio}>{bio}</p>
        ) : (
          <p className={styles.bioMuted}>
            Public profile details are limited. Use the links below to learn
            more about {name}.
          </p>
        )}
        <div className={styles.profileLinks}>
          {links.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noreferrer">
              {label}
              <span aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
        <p className={styles.sourceNote}>
          Profile details refreshed from public sources at build time.
        </p>
      </ProfileBody>
    </ProfileDialogShell>
  );
}

/**
 * Card for one person that opens their `PersonDialog`.
 *
 * @param {object} props
 * @param {object} props.person
 * @param {string} [props.kicker] forwarded to the dialog
 */
export function PersonCard({ person, kicker }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const { name, company, role, image } = person;
  return (
    <article className={styles.personCard}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.imageButton}
        onClick={() => setOpen(true)}
        aria-label={`Open ${name} profile`}
      >
        <img
          src={image}
          alt={`${name}, ${role || company}`}
          className={styles.personImage}
          width="320"
          height="320"
          loading="lazy"
        />
        <span className={styles.viewLabel}>View profile</span>
      </button>
      <div className={styles.personInfo}>
        <h3>{name}</h3>
        <p>{role || company}</p>
        {role && <span>{company}</span>}
      </div>
      {open && (
        <PersonDialog
          person={person}
          kicker={kicker}
          onClose={() => setOpen(false)}
          triggerRef={triggerRef}
        />
      )}
    </article>
  );
}

/**
 * Responsive grid of `PersonCard`s.
 *
 * @param {object} props
 * @param {object[]} props.people
 * @param {string} [props.kicker] forwarded to every card's dialog
 */
export default function PeopleGrid({ people, kicker }) {
  return (
    <div className={styles.peopleGrid}>
      {people.map((person) => (
        <PersonCard key={person.name} person={person} kicker={kicker} />
      ))}
    </div>
  );
}
