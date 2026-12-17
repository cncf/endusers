import peopleData from '@site/data/community-people.json';
import PeopleGrid from '../shared/PersonProfile';

export default function CommunityPeople({ section }) {
  const people = peopleData.people[section] || [];
  return <PeopleGrid people={people} />;
}
