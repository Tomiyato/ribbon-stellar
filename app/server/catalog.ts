// A small fixed gift catalog for the demo. Prices are in whole dollars (USDC on testnet).
export interface Gift { id: string; title: string; price: number; tags: string[]; merchant: string }

export const PEOPLE: Record<string, { name: string; likes: string }> = {
  mom: { name: "Mom", likes: "gardening" },
  dad: { name: "Dad", likes: "coffee" },
  leo: { name: "Leo", likes: "dinosaurs" },
  sam: { name: "Sam", likes: "soccer" },
  santa: { name: "Office Secret Santa", likes: "desk" },
};

export const CATALOG: Gift[] = [
  { id: "herb-seed-box", title: "Deluxe Herb Seed Gift Box", price: 34, tags: ["gardening"], merchant: "Green Thumb Co" },
  { id: "garden-tool-set", title: "Stainless Garden Tool Set", price: 52, tags: ["gardening"], merchant: "Green Thumb Co" },
  { id: "pruning-shears", title: "Ergonomic Pruning Shears", price: 28, tags: ["gardening"], merchant: "Green Thumb Co" },
  { id: "pour-over", title: "Ceramic Pour-Over Coffee Set", price: 38, tags: ["coffee"], merchant: "Bean Bar" },
  { id: "coffee-sampler", title: "Single-Origin Coffee Sampler", price: 29, tags: ["coffee"], merchant: "Bean Bar" },
  { id: "burr-grinder", title: "Manual Burr Grinder", price: 49, tags: ["coffee"], merchant: "Bean Bar" },
  { id: "dino-puzzle", title: "T-Rex 200-piece Puzzle", price: 18, tags: ["dinosaurs"], merchant: "Toy Attic" },
  { id: "dino-excavation", title: "Dino Fossil Excavation Kit", price: 24, tags: ["dinosaurs"], merchant: "Toy Attic" },
  { id: "dino-book", title: "Illustrated Book of Dinosaurs", price: 15, tags: ["dinosaurs"], merchant: "Toy Attic" },
  { id: "soccer-ball", title: "Match-quality Soccer Ball", price: 26, tags: ["soccer"], merchant: "Pitch Side" },
  { id: "shin-guards", title: "Lightweight Shin Guards", price: 19, tags: ["soccer"], merchant: "Pitch Side" },
  { id: "goalie-gloves", title: "Kids Goalkeeper Gloves", price: 22, tags: ["soccer"], merchant: "Pitch Side" },
  { id: "desk-plant", title: "Mini Desk Succulent Trio", price: 21, tags: ["desk"], merchant: "Green Thumb Co" },
  { id: "desk-mat", title: "Felt Desk Mat", price: 25, tags: ["desk"], merchant: "Desk Doctor" },
  { id: "cable-organizer", title: "Cable Organizer Set", price: 14, tags: ["desk"], merchant: "Desk Doctor" },
];

export const giftById = (id: string) => CATALOG.find((g) => g.id === id);
