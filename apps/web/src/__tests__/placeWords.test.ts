import { matchPlaces, offerNewPlaces, placeOptions } from '../pages/capture/placeWords';
import { cabin, cabinPlaces, house, housePlaces } from './propertiesFixtures';

const options = placeOptions([
  { property: house, places: housePlaces },
  { property: cabin, places: cabinPlaces },
]);
const found = (text: string) => matchPlaces(options, text).map((each) => each.placeId);

describe('places said in words', () => {
  it('finds one by name, not everything inside it', () => {
    expect(found('garage')).toEqual(['garage']);
    expect(found('the Garage')).toEqual(['garage']);
    expect(found('shelf 1 in the garage')).toEqual(['gshelf']);
  });

  it('offers both when two fit, and none when none does', () => {
    expect(found('shelf')).toEqual(['shelf', 'gshelf']);
    expect(found('attic')).toEqual([]);
    expect(found('')).toEqual([]);
  });

  it('offers to create inside the place named, else at the top of the property last used', () => {
    expect(offerNewPlaces(options, [house, cabin], 'top shelf in the pantry')).toEqual([
      { name: 'Top shelf', propertyId: 'h', parentId: 'pantry', inside: 'Hillside house, Pantry' },
    ]);
    expect(offerNewPlaces(options, [house, cabin], 'attic', 'c')).toEqual([{ name: 'Attic', propertyId: 'c', parentId: null, inside: 'Lake cabin' }]);
    expect(offerNewPlaces(options, [house, cabin], 'attic').map((each) => each.inside)).toEqual(['Hillside house', 'Lake cabin']);
  });
});
