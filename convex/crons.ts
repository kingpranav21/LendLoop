import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const crons = cronJobs();
crons.interval("recover automation delivery", { minutes: 1 }, internal.automationDelivery.sweep, {});
export default crons;
