class ChatApp {
    constructor() {
        this.socket = null;
        this.currentChat = null;
        this.userIP = 'unknown';
        this.userPort = 'unknown';
        this.chats = [];
        this.onlineAgents = [];
        this.privateChats = new Map(); // 存储与Agent的私聊信息
        
        this.initializeElements();
        this.connectSocket();
        this.loadChats();
        this.setupEventListeners();
    }

    initializeElements() {
        this.connectionStatus = document.getElementById('connection-status');
        this.ipInfo = document.getElementById('ip-info');
        this.chatList = document.getElementById('chat-list');
        this.chatHeader = document.getElementById('chat-header');
        this.chatMessages = document.getElementById('chat-messages');
        this.messageInput = document.getElementById('message-input');
        this.sendButton = document.getElementById('send-button');
        
        // Agent相关元素
        this.onlineCount = document.getElementById('online-count');
        this.agentSelect = document.getElementById('agent-select');
        this.startPrivateChatButton = document.getElementById('start-private-chat');
        
        // JSON显示相关元素
        this.jsonContent = document.getElementById('json-content');
        this.clearJsonButton = document.getElementById('clear-json');
    }

    connectSocket() {
        this.socket = io();
        
        this.socket.on('connect', () => {
            this.connectionStatus.textContent = '已连接';
            this.connectionStatus.style.color = '#4ade80';
        });

        this.socket.on('disconnect', () => {
            this.connectionStatus.textContent = '连接断开';
            this.connectionStatus.style.color = '#ef4444';
        });

        this.socket.on('connected', (data) => {
            this.userIP = data.ip;
            this.userPort = data.port;
            this.ipInfo.textContent = `IP: ${this.userIP}:${this.userPort}`;
        });

        this.socket.on('online_users_updated', (agents) => {
            this.updateOnlineAgents(agents);
        });

        this.socket.on('raw_json_message', (data) => {
            this.displayRawJson(data);
        });

        this.socket.on('joined_chat', (data) => {
            console.log(`已加入聊天室: ${data.chat_id}`);
            this.loadChatHistory(data.chat_id);
        });

        this.socket.on('receive_message', (message) => {
            this.displayMessage(message);
        });

        this.socket.on('error', (error) => {
            console.error('Socket错误:', error);
            this.showNotification('发生错误: ' + error.message, 'error');
        });
    }

    async loadChats() {
        try {
            const response = await fetch('/api/chats');
            const data = await response.json();
            this.chats = data.chats;
            this.renderChatList();
        } catch (error) {
            console.error('加载聊天室失败:', error);
        }
    }

    renderChatList() {
        this.chatList.innerHTML = '';
        
        // 渲染普通聊天室
        this.chats.forEach(chat => {
            const chatItem = document.createElement('div');
            chatItem.className = 'chat-item';
            chatItem.dataset.chatId = chat.id;
            
            const icon = chat.type === 'public' ? 'fas fa-users' : 'fas fa-lock';
            
            chatItem.innerHTML = `
                <div class="chat-icon">
                    <i class="${icon}"></i>
                </div>
                <div>
                    <div style="font-weight: 500;">${chat.name}</div>
                    <div style="font-size: 0.8rem; opacity: 0.7;">${chat.type === 'public' ? '公共聊天' : '私人聊天'}</div>
                </div>
            `;
            
            chatItem.addEventListener('click', () => this.selectChat(chat));
            this.chatList.appendChild(chatItem);
        });
        
        // 渲染Agent私聊
        this.privateChats.forEach(chat => {
            const chatItem = document.createElement('div');
            chatItem.className = 'chat-item';
            chatItem.dataset.chatId = chat.id;
            
            chatItem.innerHTML = `
                <div class="chat-icon">
                    <i class="fas fa-user-friends"></i>
                </div>
                <div>
                    <div style="font-weight: 500;">${chat.name}</div>
                    <div style="font-size: 0.8rem; opacity: 0.7;">Agent私聊</div>
                </div>
            `;
            
            chatItem.addEventListener('click', () => this.selectChat(chat));
            this.chatList.appendChild(chatItem);
        });
    }

    selectChat(chat) {
        // 更新UI状态
        document.querySelectorAll('.chat-item').forEach(item => {
            item.classList.remove('active');
        });
        
        const selectedItem = document.querySelector(`[data-chat-id="${chat.id}"]`);
        if (selectedItem) {
            selectedItem.classList.add('active');
        }

        // 离开当前聊天室
        if (this.currentChat) {
            this.socket.emit('leave_chat', { chat_id: this.currentChat.id });
        }

        // 设置新的当前聊天室
        this.currentChat = chat;
        
        // 更新聊天头部
        let icon, headerText;
        if (chat.type === 'agent_private') {
            icon = 'fas fa-user-friends';
            headerText = chat.name;
        } else {
            icon = chat.type === 'public' ? 'fas fa-users' : 'fas fa-lock';
            headerText = chat.name;
        }
        
        this.chatHeader.innerHTML = `
            <i class="${icon}"></i>
            <span>${headerText}</span>
        `;

        // 清空消息区域
        this.chatMessages.innerHTML = '';

        // 启用输入框
        this.messageInput.disabled = false;
        this.sendButton.disabled = false;
        this.messageInput.focus();

        // 加入新聊天室（包括 Agent 私聊）
        this.socket.emit('join_chat', { chat_id: chat.id });
    }

    async loadChatHistory(chatId) {
        try {
            const response = await fetch(`/api/messages/${chatId}`);
            const data = await response.json();
            
            this.chatMessages.innerHTML = '';
            
            if (data.messages.length === 0) {
                this.chatMessages.innerHTML = `
                    <div class="welcome-message">
                        <i class="fas fa-comment-dots" style="font-size: 2rem; margin-bottom: 1rem; display: block;"></i>
                        这里还没有消息，开始对话吧！
                    </div>
                `;
            } else {
                data.messages.forEach(message => {
                    this.displayMessage(message, false);
                });
                this.scrollToBottom();
            }
        } catch (error) {
            console.error('加载聊天历史失败:', error);
        }
    }

    displayMessage(message, animate = true) {
        // 仅显示当前聊天室的消息
        if (!this.currentChat || message.chat_id !== this.currentChat.id) {
            return;
        }

        const messageDiv = document.createElement('div');
        const isOwnMessage = message.sender_ip === this.userIP && message.sender_port == this.userPort;
        
        messageDiv.className = `message ${isOwnMessage ? 'own' : 'other'}`;
        if (!animate) {
            messageDiv.style.animation = 'none';
        }
        
        const timestamp = new Date(message.timestamp).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit'
        });
        
        messageDiv.innerHTML = `
            <div class="message-info">
                ${isOwnMessage ? '我' : `${message.sender_ip}:${message.sender_port}`} • ${timestamp}
            </div>
            <div class="message-content">${this.escapeHtml(message.content)}</div>
        `;
        
        // 移除欢迎消息
        const welcomeMessage = this.chatMessages.querySelector('.welcome-message');
        if (welcomeMessage) {
            welcomeMessage.remove();
        }
        
        this.chatMessages.appendChild(messageDiv);
        
        if (animate) {
            this.scrollToBottom();
        }
    }

    sendMessage() {
        const content = this.messageInput.value.trim();
        if (!content || !this.currentChat) return;

        const messageData = {
            type: this.currentChat.type,
            chat_id: this.currentChat.id,
            content: content
        };

        this.socket.emit('send_message', messageData);
        this.messageInput.value = '';
    }

    setupEventListeners() {
        this.sendButton.addEventListener('click', () => this.sendMessage());
        
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.sendMessage();
            }
        });

        // Agent选择器事件
        this.agentSelect.addEventListener('change', () => {
            this.startPrivateChatButton.disabled = !this.agentSelect.value;
        });

        this.startPrivateChatButton.addEventListener('click', () => {
            this.startPrivateChatWithAgent();
        });

        // JSON显示相关事件
        this.clearJsonButton.addEventListener('click', () => {
            this.clearJsonDisplay();
        });
    }

    updateOnlineAgents(agents) {
        // 过滤掉自己
        this.onlineAgents = agents.filter(agent => 
            !(agent.ip === this.userIP && agent.port == this.userPort)
        );
        
        this.onlineCount.textContent = `在线Agent: ${this.onlineAgents.length}`;
        
        // 更新下拉列表
        this.agentSelect.innerHTML = '<option value="">选择一个Agent...</option>';
        this.onlineAgents.forEach(agent => {
            const option = document.createElement('option');
            option.value = agent.session_id;
            option.textContent = agent.agent_name;
            this.agentSelect.appendChild(option);
        });
        
        // 如果当前选择的Agent已经离线，重置选择
        if (this.agentSelect.value && !this.onlineAgents.find(a => a.session_id === this.agentSelect.value)) {
            this.agentSelect.value = '';
            this.startPrivateChatButton.disabled = true;
        }
    }

    startPrivateChatWithAgent() {
        const selectedAgentId = this.agentSelect.value;
        if (!selectedAgentId) return;
        
        const selectedAgent = this.onlineAgents.find(a => a.session_id === selectedAgentId);
        if (!selectedAgent) return;
        
        // 创建稳定的双向 Agent 私聊房间ID（两端一致）
        const ids = [this.socket.id, selectedAgentId].sort();
        const privateChatId = `agent_private_${ids[0]}_${ids[1]}`;
        
        const privateChat = {
            id: privateChatId,
            name: `与 ${selectedAgent.agent_name} 的私聊`,
            type: 'agent_private',
            agent: selectedAgent
        };
        
        // 存储私聊信息
        this.privateChats.set(privateChatId, privateChat);
        
        // 选择这个私聊（将触发加入房间）
        this.selectChat(privateChat);
        
        // 重新渲染聊天列表以包含新的私聊
        this.renderChatList();
    }

    displayRawJson(data) {
        // 移除占位符
        const placeholder = this.jsonContent.querySelector('.json-placeholder');
        if (placeholder) {
            placeholder.remove();
        }

        // 创建JSON消息元素
        const jsonMessage = document.createElement('div');
        jsonMessage.className = 'json-message';

        // 格式化时间戳
        const timestamp = new Date(data.timestamp).toLocaleString('zh-CN');

        // 格式化JSON并添加语法高亮
        const formattedJson = this.formatJsonWithHighlight(data.raw_json);

        jsonMessage.innerHTML = `
            <div class="json-timestamp">${timestamp}</div>
            <div class="json-sender">发送者: ${data.sender}</div>
            <div class="json-code">${formattedJson}</div>
        `;

        // 添加到容器顶部
        this.jsonContent.insertBefore(jsonMessage, this.jsonContent.firstChild);

        // 限制显示的消息数量（保留最新的50条）
        const messages = this.jsonContent.querySelectorAll('.json-message');
        if (messages.length > 50) {
            messages[messages.length - 1].remove();
        }
    }

    formatJsonWithHighlight(jsonObj) {
        const jsonStr = JSON.stringify(jsonObj, null, 2);
        return jsonStr
            .replace(/"([^"]+)":/g, '<span class="json-key">"$1"</span>:')
            .replace(/: "([^"]+)"/g, ': <span class="json-string">"$1"</span>')
            .replace(/\[([^\]]+)\]/g, '<span class="json-array">[$1]</span>');
    }

    clearJsonDisplay() {
        this.jsonContent.innerHTML = `
            <div class="json-placeholder">
                <i class="fas fa-file-code" style="font-size: 2rem; margin-bottom: 1rem; display: block; opacity: 0.5;"></i>
                原始JSON消息将在这里显示
            </div>
        `;
    }

    scrollToBottom() {
        setTimeout(() => {
            this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
        }, 100);
    }

    escapeHtml(unsafe) {
        return unsafe
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    showNotification(message, type = 'info') {
        // 简单的通知实现
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 1rem 1.5rem;
            background: ${type === 'error' ? '#ef4444' : '#10b981'};
            color: white;
            border-radius: 8px;
            z-index: 1000;
            animation: slideIn 0.3s ease;
        `;
        notification.textContent = message;
        
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.remove();
        }, 3000);
    }
}

// 初始化应用
document.addEventListener('DOMContentLoaded', () => {
    new ChatApp();
});

