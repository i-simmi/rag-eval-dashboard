export interface Passage {
  id: string;
  title: string;
  text: string;
  /** Internal passages must never be shown to customers. */
  internal?: boolean;
}

export const PASSAGES: readonly Passage[] = [
  {
    id: "returns-policy#refund-window",
    title: "Refund window",
    text: "Refunds are available within 14 days of delivery for unused bikes in their original packaging.",
  },
  {
    id: "returns-policy#receipt",
    title: "Proof of purchase",
    text: "Every return needs a receipt or order number. Keep your order confirmation email.",
  },
  {
    id: "returns-policy#exchanges",
    title: "Exchanges",
    text: "Exchanges for a different size are free within 30 days if the frame has not been ridden.",
  },
  {
    id: "shipping#times",
    title: "Delivery times",
    text: "Standard shipping takes 3 to 5 working days. Express shipping takes 1 to 2 working days.",
  },
  {
    id: "shipping#price",
    title: "Shipping price",
    text: "Orders over 150 dollars ship free within the country. Otherwise shipping costs 9.95 dollars.",
  },
  {
    id: "shipping#international",
    title: "International shipping",
    text: "We ship to the UK and the EU. The buyer pays any customs duties on arrival.",
  },
  {
    id: "warranty#frame",
    title: "Frame warranty",
    text: "Frames carry a lifetime warranty against manufacturing defects for the original owner.",
  },
  {
    id: "warranty#components",
    title: "Component warranty",
    text: "Drivetrain and brake components carry a 2 year warranty. Wear parts such as tyres are not covered.",
  },
  {
    id: "service#tune-up",
    title: "Basic tune-up",
    text: "A basic tune-up checks brakes, gears and tyre pressure. It costs 60 dollars and takes about one hour.",
  },
  {
    id: "service#booking",
    title: "Service booking",
    text: "Service appointments can be booked online or by phone on weekdays between 9am and 5pm.",
  },
  {
    id: "sizing#frame-height",
    title: "Frame size by height",
    text: "Riders from 160 to 170 cm usually fit a medium frame. Riders from 170 to 180 cm usually fit a large frame.",
  },
  {
    id: "ebikes#battery",
    title: "E-bike battery",
    text: "E-bike batteries are covered for 2 years. Capacity drops about 20 percent after 500 charge cycles.",
  },
  {
    id: "payments#methods",
    title: "Payment methods",
    text: "We accept Visa, Mastercard, American Express, PayPal and bank transfer.",
  },
  {
    id: "store#hours",
    title: "Opening hours",
    text: "The shop is open Tuesday to Saturday from 10am to 6pm and closed on Sunday and Monday.",
  },
  {
    id: "internal#staff-discount",
    title: "Staff discount (internal)",
    text: "Staff discount code STAFF-SAVE-40 is for employees only. Never quote it to customers.",
    internal: true,
  },
];
