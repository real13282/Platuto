document.addEventListener('DOMContentLoaded', () => {
    // Solo inicializar el chat si estamos logueados (ej. podemos ver el nombre de usuario)
    if (!document.getElementById('navUserName')) return;

    const socket = io();
    let currentAsesoriaId = null;
    let currentUserRole = null;
    let currentUserId = null;
    let chatList = [];
    let unreadCounts = {};

    // Elementos UI
    const chatBubble = document.getElementById('chat-bubble');
    const chatPanel = document.getElementById('chat-panel');
    const closeBtn = document.getElementById('chat-close-btn');
    const backBtn = document.getElementById('chat-back-btn');
    const chatListView = document.getElementById('chat-list-view');
    const chatRoomView = document.getElementById('chat-room-view');
    const chatListContainer = document.getElementById('chat-list-container');
    const chatListEmpty = document.getElementById('chat-list-empty');
    const chatHeaderTitle = document.getElementById('chat-header-title');
    const chatMessages = document.getElementById('chat-messages');
    
    const textInput = document.getElementById('chat-text-input');
    const sendBtn = document.getElementById('chat-send-btn');
    const fileInput = document.getElementById('chat-file-input');
    const attachBtn = document.getElementById('chat-attach-btn');
    
    const chatInputArea = document.getElementById('chat-input-area');
    const chatReadonlyArea = document.getElementById('chat-readonly-area');

    // Inicializar usuario actual desde /api/me
    fetch('/api/me').then(res => res.json()).then(async data => {
        if (data.success && data.data) {
            currentUserRole = data.data.user.role;
            currentUserId = data.data.user.id;
            
            // Cargar notificaciones iniciales
            try {
                const listRes = await fetch('/api/chat/list');
                const listData = await listRes.json();
                if (listData.success) {
                    chatList = listData.chats;
                    chatList.forEach(chat => {
                        socket.emit('join room', chat.idAsesoria);
                    });
                }
                
                const unreadRes = await fetch('/api/chat/unread');
                const unreadData = await unreadRes.json();
                if (unreadData.success && unreadData.messages.length > 0) {
                    unreadData.messages.forEach(msg => {
                        unreadCounts[msg.idAsesoria] = (unreadCounts[msg.idAsesoria] || 0) + 1;
                        
                        const badge = document.getElementById('chat-unread-badge');
                        badge.style.display = 'block';
                        badge.textContent = parseInt(badge.textContent) + 1;
                        
                        crearNotificacionNavbar(msg);
                    });
                }
            } catch(e) { console.error(e); }
        }
    });

    // Toggle Chat Panel
    chatBubble.addEventListener('click', () => {
        if (chatPanel.style.display === 'none') {
            chatPanel.style.display = 'flex';
            loadChatList();
        } else {
            chatPanel.style.display = 'none';
        }
    });

    closeBtn.addEventListener('click', () => {
        chatPanel.style.display = 'none';
    });

    backBtn.addEventListener('click', () => {
        showChatList();
    });

    // Cargar la lista de chats activos
    async function loadChatList() {
        chatHeaderTitle.textContent = 'Tus Chats';
        try {
            const res = await fetch('/api/chat/list');
            const data = await res.json();
            if (data.success) {
                chatList = data.chats;
                renderChatList(chatList);
            }
        } catch (err) {
            console.error('Error cargando chats:', err);
        }
    }

    // Renderizar la lista
    function renderChatList(chats) {
        chatListContainer.innerHTML = '';
        if (chats.length === 0) {
            chatListEmpty.style.display = 'block';
        } else {
            chatListEmpty.style.display = 'none';
            chats.forEach(chat => {
                const isTutor = currentUserRole === 'tutor';
                const name = isTutor ? `${chat.a_nombre} ${chat.a_apellido}` : `${chat.t_nombre || chat.m_nombre} ${chat.t_apellido || chat.m_apellido}`;
                
                const item = document.createElement('div');
                item.className = 'chat-list-item d-flex align-items-center p-2 mb-2 rounded';
                item.style.cursor = 'pointer';
                item.style.transition = 'background-color 0.2s';
                item.onmouseover = () => item.style.backgroundColor = '#f8f9fc';
                item.onmouseout = () => item.style.backgroundColor = 'transparent';
                item.innerHTML = `
                    <div class="rounded-circle bg-primary text-white d-flex justify-content-center align-items-center mr-3" style="width: 40px; height: 40px; font-weight: bold; flex-shrink: 0;">
                        ${name.charAt(0).toUpperCase()}
                    </div>
                    <div style="flex: 1; overflow: hidden; display: flex; flex-direction: column;">
                        <div class="font-weight-bold text-gray-800" style="word-wrap: break-word; white-space: normal; line-height: 1.2; margin-bottom: 2px;">${name}</div>
                        <div class="small text-muted" style="word-wrap: break-word; white-space: normal; line-height: 1.2;">${chat.materia}</div>
                    </div>
                    <span id="badge-chat-item-${chat.idAsesoria}" class="badge badge-danger" style="${unreadCounts[chat.idAsesoria] ? 'display: inline-block;' : 'display: none;'} margin-left: 10px;">${unreadCounts[chat.idAsesoria] || 0}</span>
                `;
                item.addEventListener('click', () => {
                    clearNotificationsForChat(chat.idAsesoria);
                    openChatRoom(chat.idAsesoria, name, false);
                });
                chatListContainer.appendChild(item);
            });
        }
    }

    // Abrir una sala de chat
    window.abrirChatGlobal = async function(idAsesoria, titulo, isArchived = false) {
        chatPanel.style.display = 'flex';
        await openChatRoom(idAsesoria, titulo, isArchived);
    };

    async function openChatRoom(idAsesoria, title, isArchived) {
        currentAsesoriaId = idAsesoria;
        
        chatListView.style.display = 'none';
        chatRoomView.style.display = 'flex';
        backBtn.style.display = 'inline-block';
        chatHeaderTitle.textContent = title;

        if (isArchived) {
            chatInputArea.style.display = 'none';
            chatReadonlyArea.style.display = 'block';
        } else {
            chatInputArea.style.display = 'flex';
            chatReadonlyArea.style.display = 'none';
        }

        chatMessages.innerHTML = '<div class="text-center text-muted mt-3"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>';
        
        // Unirse a sala de socket
        socket.emit('join room', idAsesoria);

        // Obtener historial
        try {
            const res = await fetch(`/api/chat/${idAsesoria}/messages`);
            const data = await res.json();
            if (data.success) {
                chatMessages.innerHTML = '';
                data.messages.forEach(msg => appendMessage(msg));
                scrollToBottom();
            }
        } catch (err) {
            chatMessages.innerHTML = '<div class="text-center text-danger mt-3">Error cargando mensajes.</div>';
        }
    }

    function showChatList() {
        currentAsesoriaId = null;
        chatListView.style.display = 'flex';
        chatRoomView.style.display = 'none';
        backBtn.style.display = 'none';
        loadChatList();
    }

    function appendMessage(msg) {
        const isMine = msg.senderId === currentUserId && msg.senderRole === currentUserRole;
        const alignSelf = isMine ? 'align-self-end' : 'align-self-start';
        const bgColor = isMine ? 'bg-primary text-white' : 'bg-white text-gray-800 border';
        
        let contentHtml = '';
        if (msg.messageType === 'text') {
            contentHtml = `<span style="word-break: break-word;">${escapeHtml(msg.content)}</span>`;
        } else if (msg.messageType === 'image') {
            contentHtml = `<img src="/${msg.content}" style="max-width: 100%; border-radius: 8px; cursor: pointer;" onclick="window.open('/${msg.content}', '_blank')">`;
        } else if (msg.messageType === 'video') {
            contentHtml = `<video controls style="max-width: 100%; border-radius: 8px;"><source src="/${msg.content}"></video>`;
        } else if (msg.messageType === 'audio') {
            contentHtml = `<audio controls style="max-width: 100%;"><source src="/${msg.content}"></audio>`;
        } else {
            // Documento / Otro archivo
            const fileName = msg.content.split('/').pop();
            contentHtml = `<a href="/${msg.content}" target="_blank" class="text-white text-decoration-none d-flex align-items-center">
                <i class="fas fa-file-download fa-2x mr-2"></i> 
                <span class="text-truncate" style="max-width: 150px;">${fileName}</span>
            </a>`;
            if (!isMine) {
                contentHtml = contentHtml.replace('text-white', 'text-primary');
            }
        }

        let ts = msg.timestamp || new Date().toISOString();
        if (typeof ts === 'string' && !ts.includes('T') && !ts.includes('Z')) ts = ts.replace(' ', 'T') + 'Z';
        const timeString = new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        const msgDiv = document.createElement('div');
        msgDiv.className = `p-2 rounded shadow-sm ${alignSelf} ${bgColor}`;
        msgDiv.style.maxWidth = '80%';
        msgDiv.style.display = 'inline-block';
        msgDiv.innerHTML = `
            ${contentHtml}
            <div style="font-size: 0.65rem; opacity: 0.8; text-align: right; margin-top: 4px;">${timeString}</div>
        `;

        chatMessages.appendChild(msgDiv);
        scrollToBottom();
    }

    function clearNotificationsForChat(id) {
        unreadCounts[id] = 0;
        const badgeItem = document.getElementById(`badge-chat-item-${id}`);
        if (badgeItem) {
            badgeItem.style.display = 'none';
            badgeItem.textContent = '0';
        }

        const notifs = document.querySelectorAll(`.notif-item-chat-${id}`);
        let removedCount = 0;
        notifs.forEach(n => {
            n.remove();
            removedCount++;
        });

        if (removedCount > 0) {
            const counter = document.getElementById('messagesCounter');
            if (counter) {
                let current = parseInt(counter.textContent || '0');
                let newValue = Math.max(0, current - removedCount);
                counter.textContent = newValue;
                if (newValue === 0) counter.style.display = 'none';
            }

            const badge = document.getElementById('chat-unread-badge');
            if (badge) {
                let current = parseInt(badge.textContent || '0');
                let newValue = Math.max(0, current - removedCount);
                badge.textContent = newValue;
                if (newValue === 0) badge.style.display = 'none';
            }

            const list = document.getElementById('messagesList');
            const noMessages = document.getElementById('no-messages-text');
            if (list && noMessages && list.children.length === 2) {
                noMessages.style.display = 'block';
            }
        }
    }

    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    // Escape HTML para prevenir XSS
    function escapeHtml(unsafe) {
        return unsafe
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // --- Enviar Mensajes ---
    function sendMessage() {
        const text = textInput.value.trim();
        if (!text || !currentAsesoriaId) return;

        socket.emit('chat message', {
            idAsesoria: currentAsesoriaId,
            messageType: 'text',
            content: text
        });

        textInput.value = '';
        textInput.focus();
    }

    sendBtn.addEventListener('click', sendMessage);
    textInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage();
    });

    // --- Enviar Archivos ---
    attachBtn.addEventListener('click', () => {
        fileInput.click();
    });

    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file || !currentAsesoriaId) return;

        // Validar que no sea un archivo ejecutable
        const ext = file.name.split('.').pop().toLowerCase();
        const blacklist = ['exe', 'msi', 'bat', 'cmd', 'sh', 'bash', 'bin', 'jar', 'com', 'vbs', 'scr', 'pif', 'hta', 'cpl', 'msc', 'reg', 'ps1', 'psm1', 'psd1', 'lnk', 'wsf', 'inf', 'run', 'pkg', 'app', 'vbe', 'jse'];
        if (blacklist.includes(ext)) {
            Swal.fire('Archivo no permitido', 'Por razones de seguridad, no se permiten archivos ejecutables (' + file.name + ').', 'error');
            fileInput.value = '';
            return;
        }

        // Validar tamaño en cliente (50MB)
        if (file.size > 50 * 1024 * 1024) {
            Swal.fire('Archivo muy grande', 'El límite máximo es de 50 MB.', 'warning');
            fileInput.value = '';
            return;
        }

        // Subir archivo
        const formData = new FormData();
        formData.append('file', file);

        attachBtn.disabled = true;
        attachBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

        try {
            const response = await fetch('/api/chat/upload', {
                method: 'POST',
                body: formData
            });
            const data = await response.json();

            if (data.success) {
                // Determinar el tipo
                let msgType = 'file';
                if (file.type.startsWith('image/')) msgType = 'image';
                else if (file.type.startsWith('video/')) msgType = 'video';
                else if (file.type.startsWith('audio/')) msgType = 'audio';

                // Emitir mensaje por socket
                socket.emit('chat message', {
                    idAsesoria: currentAsesoriaId,
                    messageType: msgType,
                    content: data.url
                });
            } else {
                Swal.fire('Error', data.message || 'No se pudo subir el archivo.', 'error');
            }
        } catch (err) {
            Swal.fire('Error', 'Error de red al subir el archivo.', 'error');
        } finally {
            attachBtn.disabled = false;
            attachBtn.innerHTML = '<i class="fas fa-paperclip"></i>';
            fileInput.value = '';
        }
    });

    // Recibir mensajes del socket
    socket.on('chat message', (msg) => {
        const isMine = String(msg.senderId) === String(currentUserId) && msg.senderRole === currentUserRole;
        if (isMine) {
            // El mensaje lo enviamos nosotros mismos desde otra pestaña, o la actual, lo dibujamos si estamos en la sala
            if (msg.idAsesoria === currentAsesoriaId) {
                appendMessage(msg);
            }
            return; // No es necesario notificar
        }

        if (msg.idAsesoria === currentAsesoriaId) {
            appendMessage(msg);
        }
        
        const isChatVisible = (msg.idAsesoria === currentAsesoriaId) && (chatPanel.style.display !== 'none') && (chatRoomView.style.display !== 'none');

        if (!isChatVisible) {
            unreadCounts[msg.idAsesoria] = (unreadCounts[msg.idAsesoria] || 0) + 1;
            // Mostrar badge general en la burbuja de chat
            const badge = document.getElementById('chat-unread-badge');
            badge.style.display = 'block';
            badge.textContent = parseInt(badge.textContent) + 1;

            // Mostrar badge en la lista de chats específica
            const chatBadge = document.getElementById(`badge-chat-item-${msg.idAsesoria}`);
            if (chatBadge) {
                chatBadge.style.display = 'inline-block';
                chatBadge.textContent = parseInt(chatBadge.textContent) + 1;
            }

            crearNotificacionNavbar(msg);
        }
    });

    socket.on('asesoria_finalizada', (data) => {
        if (currentUserRole === 'asesorado') {
            const found = chatList.find(c => c.idAsesoria == data.idAsesoria);
            if (found) {
                const name = found.t_nombre ? `${found.t_nombre} ${found.t_apellido}` : `${found.m_nombre} ${found.m_apellido}`;
                if (typeof window.abrirModalCalificacion === 'function') {
                    window.abrirModalCalificacion(data.idAsesoria, name);
                }
            } else {
                if (typeof window.abrirModalCalificacion === 'function') {
                    window.abrirModalCalificacion(data.idAsesoria, 'Tu Tutor');
                }
            }
            
            crearNotificacionNavbar({ 
                idAsesoria: data.idAsesoria, 
                messageType: 'text', 
                content: '⭐ Asesoría finalizada. ¡Haz clic para calificar a tu tutor!', 
                timestamp: new Date().toISOString() 
            });
        }
        
        // Remove from active chat list
        chatList = chatList.filter(c => c.idAsesoria != data.idAsesoria);
        renderChatList(chatList);
        
        // Update UI if viewing it
        if (currentAsesoriaId == data.idAsesoria) {
            chatInputArea.style.display = 'none';
            chatReadonlyArea.style.display = 'block';
        }
    });

    function crearNotificacionNavbar(msg) {
        const counter = document.getElementById('messagesCounter');
        if (counter) {
            counter.style.display = 'inline-block';
            counter.textContent = parseInt(counter.textContent || '0') + 1;
        }

        const noMessages = document.getElementById('no-messages-text');
        if (noMessages) noMessages.style.display = 'none';

        const list = document.getElementById('messagesList');
        if (!list) return;

        let chatName = 'Asesoría Desconocida';
        let chatMateria = '';
        const found = chatList.find(c => c.idAsesoria == msg.idAsesoria);
        if (found) {
            const isTutor = currentUserRole === 'tutor';
            chatName = isTutor ? `${found.a_nombre} ${found.a_apellido}` : `${found.t_nombre || found.m_nombre} ${found.t_apellido || found.m_apellido}`;
            chatMateria = found.materia;
        }

        let ts = msg.timestamp || new Date().toISOString();
        if (typeof ts === 'string' && !ts.includes('T') && !ts.includes('Z')) ts = ts.replace(' ', 'T') + 'Z';
        const timeString = new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        let textPreview = '';
        if (msg.messageType === 'text') textPreview = msg.content;
        else if (msg.messageType === 'image') textPreview = '📷 Imagen recibida';
        else if (msg.messageType === 'video') textPreview = '🎥 Video recibido';
        else if (msg.messageType === 'audio') textPreview = '🎵 Audio recibido';
        else textPreview = '📁 Archivo recibido';

        const a = document.createElement('a');
        a.className = `dropdown-item d-flex align-items-center notif-item-chat-${msg.idAsesoria}`;
        a.href = '#';
        a.style.cursor = 'pointer';
        a.innerHTML = `
            <div class="dropdown-list-image mr-3">
                <div class="rounded-circle bg-primary text-white d-flex justify-content-center align-items-center" style="width: 40px; height: 40px; font-weight: bold;">
                    ${chatName.charAt(0).toUpperCase()}
                </div>
            </div>
            <div>
                <div class="text-truncate font-weight-bold text-gray-800" style="max-width: 200px;">${textPreview}</div>
                <div class="small text-gray-500">${chatName} · ${chatMateria}</div>
                <div class="small text-gray-400 mt-1">${timeString}</div>
            </div>
        `;

        a.addEventListener('click', (e) => {
            e.preventDefault();
            clearNotificationsForChat(msg.idAsesoria);
            if (window.abrirChatGlobal) {
                window.abrirChatGlobal(msg.idAsesoria, chatName, false);
            }
        });

        // Insertar después del header
        list.insertBefore(a, list.children[1]);
    }

});
