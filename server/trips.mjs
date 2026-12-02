// Server-side registry of public routes. Cloud functions are bundled from static
// imports, so every slug in data/site.json needs one line here (a test enforces it).
import iceland from '../data/trips/iceland.json' with {type:'json'};
import brussels from '../data/trips/brussels.json' with {type:'json'};
import paris from '../data/trips/paris.json' with {type:'json'};

import faroe from '../data/trips/faroe.json' with {type:'json'};

export const trips = Object.freeze({iceland, brussels, paris, faroe});
export function stopAt(params) {
  const slug=params.get('trip'),dayText=params.get('day'),stopText=params.get('stop');
  if(!Object.hasOwn(trips,slug||'')||!/^\d{1,2}$/.test(dayText||'')||!/^\d{1,2}$/.test(stopText||''))return {status:400};
  const trip=trips[slug],stop=trip.days[Number(dayText)]?.s[Number(stopText)];
  return stop?{trip,stop,day:trip.days[Number(dayText)]}:{status:404};
}
