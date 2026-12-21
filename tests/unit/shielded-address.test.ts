import { it, expect } from "vitest";
import { bech32, bech32m } from "@scure/base";
import { shieldedAddress } from "../../src/domain/shielded-address";

// Zcash ZIP 316 reference addresses, including Orchard-only, Sapling-only,
// shielded pairs and UAs with a transparent receiver. Only addresses are kept.
// https://github.com/zcash/zcash-test-vectors/blob/master/test-vectors/json/unified_address.json
const unified = [
  "u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf",
  "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx",
  "u1ay3aawlldjrmxqnjf5medr5ma6p3acnet464ht8lmwplq5cd3ugytcmlf96rrmtgwldc75x94qn4n8pgen36y8tywlq6yjk7lkf3fa8wzjrav8z2xpxqnrnmjxh8tmz6jhfh425t7f3vy6p4pd3zmqayq49efl2c4xydc0gszg660q9p",
  "u1snf9yr883aj2hm8pksp9aymnqdwzy42rpzuffevj35hhxeckays5pcpeq7vy2mtgzlcuc4mnh9443qnuyje0yx6h59angywka4v2ap6kchh2j96ezf9w0c0auyz3wwts2lx5gmk2sk9",
  "u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0",
  "u187vrwl4ampyxd5m6aj38n4ndkmj8v6gs97hkt23aps3sn5k89a0gk2smluexgdprcrtm56ezc5c7tjwlrnnl79tjtrxmqd42c5mpyz7g",
];
const sapling =
  "zs1mrhc9y7jdh5r9ece8u5khgvj9kg0zgkxzdduyv0whkg7lkcrkx5xqem3e48avjq9wn2rukydkwn";

it("preserves supported mainnet addresses verbatim", () => {
  for (const value of [...unified, sapling])
    expect(shieldedAddress(value)).toBe(value);
});
it("rejects other networks and encoding variants without reflecting the address", () => {
  const ua = unified[4];
  const raw = bech32m.decodeToBytes(ua, false);
  const zs = bech32.decodeToBytes(sapling);
  for (const value of [
    null,
    {},
    false,
    12,
    "",
    "t1".padEnd(35, "1"),
    "tex1".padEnd(42, "a"),
    "u1" + "q".repeat(10000),
    ua.toUpperCase(),
    " " + ua,
    ua + " ",
    ua.slice(0, -1) + "a",
    bech32m.encode("utest", raw.words, false),
    bech32m.encode("tu", raw.words, false),
    bech32.encode("u", raw.words, false),
    bech32m.encode("zs", zs.words),
    bech32.encode("ztestsapling", zs.words, false),
    bech32.encodeFromBytes("zs", new Uint8Array(42)),
    bech32.encodeFromBytes("zs", new Uint8Array(43)),
    bech32.encodeFromBytes("zs", new Uint8Array(43).fill(255)),
  ]) {
    expect(() => shieldedAddress(value)).toThrow(
      /^Noir requires a valid mainnet shielded Zcash address\.$/,
    );
  }
});

// Independently encoded malformed receiver lists, all with valid Bech32m checksums.
it.each([
  [
    "transparent and unknown only",
    "u1hk3nhugfu6qpke3v4stg399nuj68l9ffvtzj2prf7nfn2nm40mg5cmeq6fexf6jrch7ny78d2yq7k6k06snm47clq5wv95hpfcktl3ve",
  ],
  [
    "repeated Orchard",
    "u10kle4cxgfn0seu34g6hp9uvpu88tyvz89k4prdet3xmxncwwpy20ee35xe4jc6aurr5pw8qs5dwv0pmr5jgvg2p0rr5mtd49fvksgzg0200dq2l0z84j2s6zedsk2vwd7ausqgrumc7juj5zw3psu5dl8x4ha8kspfc9cztj25z0lxl2",
  ],
  [
    "wrong padding",
    "u1twuxfemw6ee8t4lhzy3mtegcqsajh705g78pkc75gxa7wprleynnv9yrslwjp7dny33f4qvxvhcgmtzj8naxcrfgmapu8st3qygnshu0",
  ],
  [
    "out of order",
    "u1997pzt7kgv6t756hm4y2ppch2n85usazzw5tlg0aexfk0k5nzktp2948xq4rqfynayq464g88jdc39x8eea6kqezms6kfendpke98wg5h2ufvu5zkpy5ruzn0fz5u95lutnmy8v5xhh5yyzjhnjkgl0c0la5yqj0x7sfd4dhfywq3meh",
  ],
  [
    "invalid key",
    "u167v4z020ek5th4zsfcxsa7ft8m00yr5rr5twxvdaxuz8cx6836q87uqfqel8n3w4kkvtuhs9yeh4kcz8ers9r9auggztxctkzv9w54a7",
  ],
  [
    "two transparent types",
    "u192exvtqj42d2ruj5dxw5x5yq9dctfx42qqv94dz3fmcwue9yxvc5j84hddmtf2r3zu4kddvxg8zhsq59nm3rr7spxck998capq4tudxqvm9xg4yc8qp32a7y29c645puqkh64sl3ptg9axze7wpcu7qnmsg6ehjedek427g8wxnsdy",
  ],
  [
    "truncated receiver",
    "u1czl5vd2z3xdgd2d456up73f8x4vpke5r5y75ct49mkflhan8n5dcsv2fq26gd704dne8aqwvcpstlqrawk4csttmstaw64wf78gqsjwxns",
  ],
])("rejects %s", (_name, value) => {
  expect(bech32m.decodeToBytes(value, false).prefix).toBe("u");
  expect(() => shieldedAddress(value)).toThrow();
});
