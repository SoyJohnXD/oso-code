import { connect } from "node:net";

const STORE = { host: "127.0.0.1", port: 1 };

export function sendToStore(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(STORE);
    socket.setEncoding("utf8");
    socket.once("error", reject);
    socket.once("data", (answer: string) => {
      socket.end();
      resolve(answer);
    });
    socket.write(`${command}\n`);
  });
}
