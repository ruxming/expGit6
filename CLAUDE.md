# 聊天系统说明（聚焦 Public / Private 分类）

## 概述
本系统是一个基于 Python Flask + Flask-SocketIO + MongoDB 的实时聊天应用，前端通过 Socket.IO 客户端与后端进行 WebSocket 通信。系统支持按聊天室（房间）进行分组交流，核心分为两类：Public（公共聊天室）与 Private（私密聊天室）。

- 后端：`Flask` + `Flask-SocketIO`，消息事件经由房间广播
- 数据库：`MongoDB`（`messages` 集合用于持久化聊天记录）
- 前端：HTML + JavaScript + Socket.IO 客户端
- 主要接口与事件：`join_chat` / `leave_chat` / `send_message` / `receive_message` / `raw_json_message`，以及 `GET /api/chats`、`GET /api/messages/<chat_id>`、`GET /api/online-agents`

## Public 与 Private 分类
### 1) 定义
- Public（公共聊天室）
  - 面向所有加入该公共房间的在线用户，消息以房间广播的方式分发。
  - 示例房间：`chat_public_1`、`chat_public_2`。
- Private（私密聊天室）
  - 面向加入该私密房间的成员，消息仅在该房间内可见，与公共房间完全隔离。
  - 示例房间：`chat_private_1`、`chat_private_2`。

两者都是“房间”维度的隔离：只要客户端加入了对应房间，就可以接收并发送该房间的消息；不加入则不可见。系统当前未启用用户认证与权限控制，房间的私密性基于加入/不加入的逻辑隔离实现。

### 2) 房间加入/退出
- 加入房间：客户端发送 `join_chat` 事件，后端将该连接加入到对应房间；成功后后端下发 `joined_chat` 事件。
- 退出房间：客户端发送 `leave_chat` 事件，后端将该连接从房间移除；成功后后端下发 `left_chat` 事件。

### 3) 消息发送与接收（事件流）
- 发送消息：客户端向后端发送 `send_message` 事件，携带以下载荷：
  ```json
  {
    "type": "public | private",
    "chat_id": "chat_public_1 | chat_private_1",
    "content": "消息内容"
  }
  ```
- 后端处理后，会：
  - 将消息保存到 MongoDB（`messages` 集合，包含 type/chat_id/sender_ip/sender_port/content/timestamp）。
  - 通过房间广播下发 `receive_message` 事件给该房间所有成员。
  - 另行向所有客户端广播一个用于右侧展示的原始 JSON：`raw_json_message`。

- 接收消息：所有在该房间内的客户端都会收到下述结构的消息：
  ```json
  {
    "type": "public | private",
    "chat_id": "chat_public_1 | chat_private_1",
    "sender_ip": "127.0.0.1",
    "sender_port": "47400",
    "content": "消息内容",
    "timestamp": "2025-01-30T10:00:00Z"
  }
  ```

### 4) 原始 JSON 展示（raw_json_message）
后端会根据消息类型同时广播一个原始 JSON 字段，供前端右侧“原始 JSON”区域显示：
- Public 消息：
  ```json
  { "public": "message <content>" }
  ```
- Private 消息：
  ```json
  { "private": [ "<sender_ip:sender_port>", "message <content>" ] }
  ```
（注：系统还支持一个“Agent 私聊扩展”`agent_private` 类型，用于指向特定在线 Agent；此为对 Private 的扩展，不是本分类的核心。）

### 5) 历史消息与持久化
- 历史消息查询：`GET /api/messages/<chat_id>` 返回指定房间的最近消息（按时间升序，最多 100 条）。
- 数据持久化：后端在收到消息后，会将消息写入 MongoDB 的 `messages` 集合（若 MongoDB 连接可用）。

### 6) 房间列表与在线用户
- 房间列表：`GET /api/chats` 返回当前可加入的房间与类型（public/private）。示例：
  ```json
  { "chats": [
    { "id": "chat_public_1",  "name": "Public Chat 1",  "type": "public" },
    { "id": "chat_public_2",  "name": "Public Chat 2",  "type": "public" },
    { "id": "chat_private_1", "name": "Private Chat 1", "type": "private" },
    { "id": "chat_private_2", "name": "Private Chat 2", "type": "private" }
  ]}
  ```
- 在线用户（Agent）：
  - 事件广播：`online_users_updated`，用于通知前端当前在线连接（含 IP:Port）列表。
  - HTTP：`GET /api/online-agents` 返回结构化的在线 Agent 信息（`session_id`、`agent_name`、`ip`、`port`、上线时间）。

## 运行与依赖
- 默认监听：`0.0.0.0:5000`（支持外部访问），调试模式开启。
- 依赖安装：`pip install -r requirements.txt`（使用 Python 3.11 虚拟环境）。
- MongoDB：默认连接 `mongodb://localhost:27017/`，数据库 `chat_system`，集合 `messages`。

## 小结
- Public 与 Private 的核心差别在“房间范围的可见性”：Public 面向公共房间的所有成员，Private 面向私密房间的成员。
- 两者的事件流与消息结构统一，区别体现在房间的命名与加入策略；历史消息均可通过房间维度查询并持久化。