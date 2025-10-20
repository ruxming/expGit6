import os
import sys
# DON'T CHANGE THIS !!!
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from flask import Flask, send_from_directory, request
from flask_socketio import SocketIO, emit, join_room, leave_room
from flask_cors import CORS
from pymongo import MongoClient
from datetime import datetime
import json

app = Flask(__name__, static_folder=os.path.join(os.path.dirname(__file__), 'static'))
app.config['SECRET_KEY'] = 'asdf#FGSgvasgf$5$WGT'

# 启用CORS
CORS(app)

# 初始化SocketIO
socketio = SocketIO(app, cors_allowed_origins="*")

# MongoDB连接
try:
    mongo_client = MongoClient('mongodb://localhost:27017/')
    db = mongo_client['chat_system']
    messages_collection = db['messages']
    users_collection = db['users']  # 预留用户集合
    mongo_connected = True
    print("MongoDB连接成功")
except Exception as e:
    print(f"MongoDB连接失败: {e}")
    db = None
    mongo_connected = False

# 在线用户管理
online_users = {}  # 存储在线用户信息 {session_id: {'ip': ip, 'port': port, 'timestamp': timestamp}}

# WebSocket事件处理
@socketio.on('connect')
def handle_connect():
    client_ip = request.environ.get('HTTP_X_FORWARDED_FOR', request.environ.get('REMOTE_ADDR', 'unknown'))
    client_port = request.environ.get('REMOTE_PORT', 'unknown')
    session_id = request.sid
    
    # 添加到在线用户列表
    online_users[session_id] = {
        'ip': client_ip,
        'port': client_port,
        'timestamp': datetime.utcnow().isoformat(),
        'agent_name': f"{client_ip}:{client_port}"
    }
    
    print(f'客户端连接: {client_ip}:{client_port}, Session: {session_id}')
    print(f'当前在线用户数: {len(online_users)}')
    
    emit('connected', {
        'ip': client_ip,
        'port': client_port,
        'message': '连接成功'
    })
    
    # 广播在线用户列表更新
    socketio.emit('online_users_updated', get_online_users_list())

@socketio.on('disconnect')
def handle_disconnect():
    session_id = request.sid
    if session_id in online_users:
        user_info = online_users[session_id]
        print(f'客户端断开连接: {user_info["agent_name"]}, Session: {session_id}')
        del online_users[session_id]
        print(f'当前在线用户数: {len(online_users)}')
        
        # 广播在线用户列表更新
        socketio.emit('online_users_updated', get_online_users_list())

def get_online_users_list():
    """获取在线用户列表"""
    return [
        {
            'session_id': sid,
            'agent_name': user_info['agent_name'],
            'ip': user_info['ip'],
            'port': user_info['port'],
            'online_since': user_info['timestamp']
        }
        for sid, user_info in online_users.items()
    ]

@socketio.on('join_chat')
def handle_join_chat(data):
    chat_id = data.get('chat_id')
    if chat_id:
        join_room(chat_id)
        emit('joined_chat', {'chat_id': chat_id})

@socketio.on('leave_chat')
def handle_leave_chat(data):
    chat_id = data.get('chat_id')
    if chat_id:
        leave_room(chat_id)
        emit('left_chat', {'chat_id': chat_id})

@socketio.on('send_message')
def handle_send_message(data):
    try:
        message_type = data.get('type')  # public 或 private 或 agent_private
        chat_id = data.get('chat_id')
        content = data.get('content')
        
        client_ip = request.environ.get('HTTP_X_FORWARDED_FOR', request.environ.get('REMOTE_ADDR', 'unknown'))
        client_port = request.environ.get('REMOTE_PORT', 'unknown')
        
        # 构造消息对象
        message = {
            'type': message_type,
            'chat_id': chat_id,
            'sender_ip': client_ip,
            'sender_port': client_port,
            'content': content,
            'timestamp': datetime.utcnow().isoformat()
        }
        
        # 保存到MongoDB
        if mongo_connected:
            messages_collection.insert_one(message.copy())
        
        # 构造原始JSON格式用于显示
        raw_json = {}
        if message_type == 'public':
            raw_json = {
                "public": f"message {content}"
            }
        elif message_type == 'private':
            raw_json = {
                "private": [f"{client_ip}:{client_port}", f"message {content}"]
            }
        elif message_type == 'agent_private':
            # Agent双向私聊：从房间ID中解析双方的session，并找出对端
            target_agent = "unknown"
            target_session = None
            sender_session = request.sid

            try:
                parts = chat_id.split('_')
                # 期望格式: agent_private_<sidA>_<sidB>（两端一致，已排序）
                if len(parts) >= 4 and parts[0] == 'agent' and parts[1] == 'private':
                    sidA = parts[2]
                    sidB = parts[3]
                    if sender_session == sidA:
                        target_session = sidB
                    elif sender_session == sidB:
                        target_session = sidA
                    else:
                        # 如果当前发送者不在ID中，默认取第一个
                        target_session = sidA

                if target_session and target_session in online_users:
                    target_agent = online_users[target_session]['agent_name']
            except Exception as _:
                pass

            raw_json = {
                "private": [target_agent, f"message {content}"]
            }
        
        # 发送消息给聊天室成员
        emit('receive_message', message, room=chat_id)
        
        # 发送原始JSON给所有连接的客户端（用于右侧显示）
        socketio.emit('raw_json_message', {
            'raw_json': raw_json,
            'sender': f"{client_ip}:{client_port}",
            'timestamp': message['timestamp']
        })
        
    except Exception as e:
        print(f'发送消息错误: {e}')
        emit('error', {'message': '发送消息失败'})

# API路由
@app.route('/api/chats')
def get_chats():
    """获取可用的聊天室列表"""
    chats = [
        {'id': 'chat_public_1', 'name': 'Public Chat 1', 'type': 'public'},
        {'id': 'chat_public_2', 'name': 'Public Chat 2', 'type': 'public'},
        {'id': 'chat_private_1', 'name': 'Private Chat 1', 'type': 'private'},
        {'id': 'chat_private_2', 'name': 'Private Chat 2', 'type': 'private'},
    ]
    return {'chats': chats}

@app.route('/api/online-agents')
def get_online_agents():
    """获取当前在线的Agent列表"""
    return {'agents': get_online_users_list()}

@app.route('/api/messages/<chat_id>')
def get_messages(chat_id):
    """获取聊天室历史消息"""
    if not mongo_connected:
        return {'messages': []}
    
    try:
        messages = list(messages_collection.find(
            {'chat_id': chat_id},
            {'_id': 0}  # 排除MongoDB的_id字段
        ).sort('timestamp', 1).limit(100))
        return {'messages': messages}
    except Exception as e:
        print(f'获取消息错误: {e}')
        return {'messages': []}

# 预留用户注册API
@app.route('/api/users', methods=['POST'])
def register_user():
    """用户注册接口（预留）"""
    return {'message': '用户注册功能暂未实现'}, 501

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve(path):
    static_folder_path = app.static_folder
    if static_folder_path is None:
            return "Static folder not configured", 404

    if path != "" and os.path.exists(os.path.join(static_folder_path, path)):
        return send_from_directory(static_folder_path, path)
    else:
        index_path = os.path.join(static_folder_path, 'index.html')
        if os.path.exists(index_path):
            return send_from_directory(static_folder_path, 'index.html')
        else:
            return "index.html not found", 404


if __name__ == '__main__':
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)
