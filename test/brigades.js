'use strict';
const assert = require('node:assert/strict');
const {assignmentsFor, replaceAssignments, aggregate, vehicleIds} = require('../lib/work-assignments');
const cars = [{id:'sahk',kasutajad:['A']},{id:'avant',kasutajad:['B']}];
const data = {autod:cars, brigaadid:[{id:'vana',autoId:'sahk',kasutajad:['A']},
  {id:'uus',autoIds:['sahk','avant'],kasutajad:['A','B','C']}]};
const section = {};
const workers = ['A','B','C'].map(id=>({id}));
replaceAssignments(section,[{liik:'brigaad',id:'vana'}],data,workers);
assert.deepEqual(vehicleIds(data,section,'A'),['sahk']);
replaceAssignments(section,[{liik:'brigaad',id:'uus'}],data,workers);
assert.deepEqual(vehicleIds(data,section,'A'),['sahk']);
assert.deepEqual(vehicleIds(data,section,'B'),['avant']);
assert.deepEqual(assignmentsFor(data,section,'D'),[]);
assert.equal(section.maarangud.length,3);
for (const id of ['A','B','C']) {
  assert.equal(section.staatus,'ootel');
  assignmentsFor(data,section,id)[0].tehtud={t:new Date().toISOString()};
  aggregate(section);
}
assert.equal(section.staatus,'tehtud');
console.log('Mitme auto ja eraldi töötajaga brigaad OK');
