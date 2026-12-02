import {trips} from './trips.mjs';
import {toPublicTrip} from './public-trip.mjs';
import icelandMeta from '../data/destinations/iceland.json' with {type:'json'};
import brusselsMeta from '../data/destinations/brussels.json' with {type:'json'};
import parisMeta from '../data/destinations/paris.json' with {type:'json'};
import faroeMeta from '../data/destinations/faroe.json' with {type:'json'};
const metas={iceland:icelandMeta,brussels:brusselsMeta,paris:parisMeta,faroe:faroeMeta};
export function publicRoute(slug){
  if(!Object.hasOwn(trips,slug||''))return null;
  const route=toPublicTrip(trips[slug]),meta=metas[slug];
  route.destination={label:meta.label,english:meta.english,image:meta.image,imageAlt:meta.imageAlt,categories:meta.categories.map(({id,label})=>({id,label}))};
  for(const day of route.days)for(const stop of day.s){
    const m=meta.stops.find(item=>item.name===stop.n);
    for(const k of ['category','placeId','placeName','image','imageAlt','credit','source'])if(m?.[k])stop[k]=m[k];
  }
  return route;
}
// Preview edits can never change the production route, even though accounts share a store.
