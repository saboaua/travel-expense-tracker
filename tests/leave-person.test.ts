import assert from "node:assert/strict";
import { fullName, personDetail, personName } from "../src/lib/leave/person";

const base = { email: "maria@x.com" };
assert.equal(personName(base), "maria@x.com", "no name: the email");
assert.equal(personName({ ...base, first_name: "Maria", last_name: "Lopez" }), "Maria Lopez", "HR's name");
assert.equal(personName({ ...base, profile_first: "Mariana", profile_last: "Diaz", first_name: "Maria", last_name: "Lopez" }), "Mariana Diaz", "the profile name wins");
assert.equal(fullName({ profile_first: "Mariana", first_name: "Maria", last_name: "Lopez" }), "Mariana Lopez", "HR fills only the gap");
assert.equal(personName({ ...base, profile_first: "  ", first_name: "Maria" }), "Maria", "a blank profile name counts as empty");
assert.equal(personDetail({ ...base, company_number: "E-1" }), "No. E-1", "no name: the email is already the title");
assert.equal(personDetail({ ...base, profile_first: "Mariana", company_number: "E-1" }), "No. E-1 · maria@x.com", "number with the email");
assert.equal(personDetail({ ...base, profile_first: "Mariana" }), "maria@x.com");
console.log("leave person names ok");
