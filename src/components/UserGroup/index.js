import userGroups from '@site/data/user-groups.json';
import PeopleGrid from '../shared/PersonProfile';
import { formatDate } from '../shared/formatDate';
import styles from './styles.module.css';

const DEFAULT_SLACK_URL = 'https://slack.cncf.io/';

/**
 * The user group whose `dir` in cncf/tab's gov.yaml matches `slug`, or
 * `undefined` when the generated data has no entry for it (a page added
 * before the next data refresh). Exported for the page-level tests.
 */
export function findGroup(slug) {
  return userGroups.groups.find((group) => group.slug === slug);
}

/**
 * Grid of a user group's leads from gov.yaml, each card opening the same
 * profile dialog the TAB roster uses, labelled with the group name.
 *
 * Renders nothing when the group is unknown or has no leads so a page can
 * keep its `## Leads` heading while the data catches up.
 */
export function UserGroupLeads({ group: slug }) {
  const group = findGroup(slug);
  if (!group || group.leads.length === 0) return null;
  return <PeopleGrid people={group.leads} kicker={group.name} />;
}

function ExternalLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Meeting({ meeting }) {
  const links = [
    ['Join', meeting.meetingUrl],
    ['Notes', meeting.notesUrl],
    ['Recordings', meeting.recordingsUrl],
  ].filter(([, href]) => href);
  return (
    <li>
      {meeting.description}
      {links.length > 0 && (
        <span className={styles.meetingLinks}>
          {links.map(([label, href]) => (
            <ExternalLink key={label} href={href}>
              {label}
            </ExternalLink>
          ))}
        </span>
      )}
    </li>
  );
}

/**
 * How to take part in a user group: charter, LFX page, meetings, Slack and
 * mailing list, straight from gov.yaml so the page never drifts from the TAB's
 * record. Hand-written bullets the source cannot express stay in the page.
 *
 * Renders nothing when the group is unknown.
 */
export function UserGroupFacts({ group: slug }) {
  const group = findGroup(slug);
  if (!group) return null;
  const { charter, website, meetings, contact } = group;
  const refreshed = formatDate(userGroups.fetchedAt);
  return (
    <div className={styles.facts}>
      <ul>
        {charter && (
          <li>
            Read the <ExternalLink href={charter}>group charter</ExternalLink>.
          </li>
        )}
        {website && (
          <li>
            Visit the{' '}
            <ExternalLink href={website.url}>{website.name}</ExternalLink>.
          </li>
        )}
        {meetings.length > 0 && (
          <li>
            Join a meeting:
            <ul>
              {meetings.map((meeting) => (
                <Meeting key={meeting.description} meeting={meeting} />
              ))}
            </ul>
          </li>
        )}
        {contact.slackChannel && (
          <li>
            Chat in{' '}
            <ExternalLink href={contact.slackUrl || DEFAULT_SLACK_URL}>
              #{contact.slackChannel}
            </ExternalLink>{' '}
            on the CNCF Slack.
          </li>
        )}
        {contact.mailingList && (
          <li>
            Subscribe to the{' '}
            <a href={`mailto:${contact.mailingList}`} rel="noreferrer">
              {contact.mailingList}
            </a>{' '}
            mailing list.
          </li>
        )}
      </ul>
      {refreshed && (
        <p className={styles.sourceNote}>
          Leads and participation details come from the{' '}
          <ExternalLink href={userGroups.source}>
            End User TAB governance file
          </ExternalLink>
          , last refreshed {refreshed}.
        </p>
      )}
    </div>
  );
}
