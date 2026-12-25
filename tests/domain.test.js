import test from 'node:test';
import assert from 'node:assert/strict';
import { freePosition, overlaps, cleanStroke, webUrl, validPosition } from '../server/domain.js';

test('office placement leaves a gap and rejects overlaps', () => {
  const first = {id:'a', ...freePosition([])};
  const second = freePosition([first]);
  assert.equal(overlaps([first], first.x, first.y), true);
  assert.equal(overlaps([first], second.x, second.y), false);
  assert.equal(overlaps([first], first.x, first.y, 'a'), false);
  assert.equal(validPosition(-1, 20), false);
});
test('only web links and bounded strokes are accepted', () => {
  assert.equal(webUrl('javascript:alert(1)'), null);
  assert.equal(webUrl('https://example.com'), 'https://example.com/');
  assert.equal(cleanStroke({points:[{x:'bad',y:4}]}), null);
  assert.deepEqual(cleanStroke({points:[{x:2000,y:-1}],color:'#123456',width:99}).points,[{x:1200,y:0}]);
  assert.equal(cleanStroke({points:[{x:1,y:2}],width:99}).width,24);
});
