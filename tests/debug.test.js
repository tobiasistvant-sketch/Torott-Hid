'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const debug = require('../js/debug.js');
const engine = require('../js/engine.js');
const story = require('../js/story.js');

const create = options => debug.create({ engine, story, ...options });

test('A fejlesztői nyilak a döntés meghozatala nélkül bejárják a jeleneteket', () => {
  const session = create();
  assert.equal(session.current.view, 'start');
  assert.equal(session.canBack, false);
  assert.equal(session.move(-1), false);
  for (let scene = 0; scene <= 6; scene++) {
    assert.equal(session.move(1), true);
    assert.equal(session.target, String(scene));
    const snapshot = session.current;
    assert.equal(snapshot.view, 'scene');
    assert.equal(snapshot.scene, scene);
    assert.deepEqual(engine.normalize(snapshot, story), snapshot);
    assert.equal(Object.keys(snapshot.decisions).length, Math.max(0, scene - 1));
  }
  assert.equal(session.move(-1), true);
  assert.equal(session.current.scene, 5);
  assert.equal(session.jump('ismeretlen'), false);
});

test('Mind az öt befejezés közvetlenül elérhető, és a reflexiós állapot megőrzi a kiválasztott befejezést', () => {
  const session = create({ initialTarget: 'reflection' });
  assert.equal(engine.ending(session.current), 'R1');
  assert.equal(session.canForward, false);
  for (const id of ['R1', 'R2', 'R3', 'R4', 'R5']) {
    assert.equal(session.jump(id), true);
    assert.equal(session.current.view, 'ending');
    assert.equal(engine.ending(session.current), id);
    assert.equal(session.move(1), true);
    assert.equal(session.current.view, 'reflection-feedback');
    assert.equal(engine.ending(session.current), id);
    assert.equal(session.move(-1), true);
    assert.equal(session.target, id);
    assert.equal(session.move(-1), true);
    assert.equal(session.target, '6');
    assert.equal(session.move(1), true);
    assert.equal(session.target, id);
  }
  assert.equal(engine.ending(create({ initialTarget: 'reflection', initialEnding: 'R3' }).current), 'R3');
});
