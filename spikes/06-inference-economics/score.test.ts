import assert from "node:assert/strict"
import test from "node:test"
import { fixtures, score } from "./score.ts"

const controls = {
  invoice: ['{"totalCents":350,"quantity":3}', '{"totalCents":375,"quantity":3}'],
  correction: ['{"day":"Friday","time":"19:00"}', '{"day":"Tuesday","time":"19:00"}'],
  missing: ['{"address":null}', '{"address":"7 Main St"}'],
  feedback: ['{"topic":"readability","sentiment":"mixed"}', '{"topic":"readability","sentiment":"positive"}'],
  notice: ['{"date":"2027-01-06","venue":"Cedar Hall"}', '{"date":"2027-01-06","venue":"Maple Hall"}']
} as const

for (const fixture of fixtures) {
  test(fixture.id, () => {
    const [right, wrong] = controls[fixture.id]
    assert.deepEqual(score(fixture, right), { parsed: true, correct: true })
    assert.deepEqual(score(fixture, wrong), { parsed: true, correct: false })
    assert.deepEqual(score(fixture, right.slice(0, -1)), { parsed: false, correct: false })
    assert.deepEqual(score(fixture, right.replace("}", ',"extra":true}')), { parsed: true, correct: false })
  })
}
