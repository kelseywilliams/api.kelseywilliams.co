import Mailjet from "node-mailjet";
import { MAILJET_API_KEY, MAILJET_SECRET } from "../config/index.js";

// Created on first use, after loadSecrets() has run (the keys are read during startup).
let mailjet = null;
export const getMailjet = () => (mailjet ??= Mailjet.apiConnect(MAILJET_API_KEY, MAILJET_SECRET));
