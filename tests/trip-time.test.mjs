import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import time from '../assets/trip-time.js';
const iceland=JSON.parse(await readFile(new URL('../data/trips/iceland.json',import.meta.url),'utf8'));
const local=(ms,zone)=>time.formatClock(time.localMinutes(ms,zone));
const near=(actual,expected,minutes=6)=>assert(Math.abs(time.parseClock(actual)-time.parseClock(expected))<=minutes,`${actual} should be within ${minutes} min of ${expected}`);

test('sunrise and sunset match published almanac values and respect the route timezone',()=>{
  const reykjavik=time.sunTimes(64.1427,-21.9134,'2026-10-03');
  near(local(reykjavik.sunrise,'Atlantic/Reykjavik'),'07:42');near(local(reykjavik.sunset,'Atlantic/Reykjavik'),'18:50');
  const brussels=time.sunTimes(50.85,4.35,'2026-10-10');
  near(local(brussels.sunrise,'Europe/Brussels'),'07:58');near(local(brussels.sunset,'Europe/Brussels'),'19:02');
  // The east of the island loses daylight about half an hour earlier than Reykjavik on the same date.
  const hofn=time.sunTimes(64.25,-15.2,'2026-10-03'),west=time.sunTimes(64.14,-21.9,'2026-10-03');
  assert(west.sunset-hofn.sunset>20*60000&&west.sunset-hofn.sunset<35*60000);
  assert.deepEqual(time.sunTimes(78.22,15.63,'2026-12-21'),{polar:'night'});
  assert.deepEqual(time.sunTimes(78.22,15.63,'2026-06-21'),{polar:'day'});
  assert.equal(time.sunTimes(64,-21,'not-a-date'),null);
});

test('timeline adds legs and visits, flags darkness and closing times, and never invents saved road time',()=>{
  const day={start:'08:00',s:[{n:'A',drive:60,stay:30},{n:'B',drive:30,stay:120,pri:'opt'},{n:'C',drive:30,stay:60,close:'11:00'},{n:'Bed',drive:60,stay:0,bed:true}]};
  const full=time.buildTimeline(day,{sunset:time.parseClock('13:00')});
  assert.deepEqual(full.rows.map(r=>[time.formatClock(r.arrive),time.formatClock(r.leave)]),[['09:00','09:30'],['10:00','12:00'],['12:30','13:30'],['14:30','14:30']]);
  assert.equal(full.driveTotal,180);assert.equal(full.stayTotal,210);
  assert.equal(full.margin,-90);assert.equal(full.darkDrive,60);
  assert.equal(full.rows[2].afterClose,true);assert.equal(full.rows[3].afterSunset,false,'arriving at the bed after dark is reported by the margin, not as a missed sight');
  assert.deepEqual(full.suggestions,[1]);assert.equal(full.resolved,true);
  const skipped=time.buildTimeline(day,{sunset:time.parseClock('13:00'),skipped:[1]});
  assert.equal(skipped.rows[1].skipped,true);
  assert.equal(skipped.rows[2].drive,60,'both legs around a skipped stop are kept');
  assert.equal(skipped.end,full.end-120,'only the visit is saved');
  assert.equal(skipped.rows[2].afterClose,false);
  const later=time.buildTimeline(day,{start:'09:15',sunset:time.parseClock('13:00')});assert.equal(later.end,full.end+75);
  // The final stop can never be skipped, and an unsolvable day says so.
  assert.equal(time.buildTimeline(day,{skipped:[3]}).rows[3].skipped,false);
  const hopeless=time.buildTimeline({start:'12:00',s:[{n:'A',drive:60,stay:10,pri:'opt'},{n:'Bed',drive:120,stay:0,bed:true}]},{sunset:time.parseClock('13:00')});
  assert.equal(hopeless.resolved,false);
  assert.equal(time.buildTimeline({s:[{n:'A'},{n:'B'}]},{}).timed,false);
});

test('every Iceland day has complete timing data and a plan that ends before dark',()=>{
  iceland.days.forEach((day,index)=>{
    assert.match(day.start,/^\d\d:\d\d$/);
    for(const stop of day.s){assert(Number.isInteger(stop.drive),stop.n);assert(Number.isInteger(stop.stay),stop.n);}
    assert(day.s.at(-1).bed,'each day ends at that night\'s stay');
    const date=`2026-10-${String(index+2).padStart(2,'0')}`,last=day.s.at(-1).ll,sun=time.sunTimes(last[0],last[1],date);
    const line=time.buildTimeline(day,{sunset:time.localMinutes(sun.sunset,iceland.timezone)});
    assert(line.margin>=0,`${day.d} ends ${-line.margin} min after sunset`);
  });
});

test('aurora verdict needs a clear sky first and treats a missing Kp forecast cautiously',()=>{
  assert.equal(time.auroraVerdict({cloud:20,kp:3}).level,'go');
  assert.equal(time.auroraVerdict({cloud:20,kp:1}).level,'maybe');
  assert.equal(time.auroraVerdict({cloud:20,kp:null}).level,'maybe');
  assert.equal(time.auroraVerdict({cloud:60,kp:4}).level,'maybe');
  assert.equal(time.auroraVerdict({cloud:60,kp:2}).level,'sleep');
  assert.equal(time.auroraVerdict({cloud:95,kp:7}).level,'sleep');
  assert.equal(time.auroraVerdict({cloud:null,kp:5}).level,'unknown');
  assert(Math.abs(time.haversineKm([64.1427,-21.9134],[63.9815,-22.6282])-39)<3);
});
