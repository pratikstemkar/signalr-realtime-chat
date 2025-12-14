'use client';

import { useSession, signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr';

interface ChatRoom {
  id: string;
  name: string;
  participants: string[];
  lastMessage?: string;
  lastMessageTime?: Date;
  unreadCount: number;
}

interface Message {
  id: string;
  senderId: string;
  senderName: string;
  content: string;
  timestamp: Date;
  roomId: string;
}

interface User {
  id: string;
  name: string;
  email: string;
}

export default function ChatPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [connection, setConnection] = useState<HubConnection | null>(null);
  const [chatRooms, setChatRooms] = useState<ChatRoom[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [isCreateRoomOpen, setIsCreateRoomOpen] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/');
    }
  }, [status, router]);

  useEffect(() => {
    if (session?.backendToken) {
      const connect = new HubConnectionBuilder()
        .withUrl(`${process.env.NEXT_PUBLIC_API_URL}/chat`, {
          accessTokenFactory: () => session.backendToken!
        })
        .withAutomaticReconnect()
        .configureLogging(LogLevel.Information)
        .build();

      connect.start()
        .then(() => {
          console.log('Connected to SignalR hub');
          setConnection(connect);

          // Join user's personal room
          connect.invoke('JoinRoom', `user_${session.user?.email}`);

          // Load user's chat rooms
          loadChatRooms();
        })
        .catch(err => console.error('Connection failed: ', err));

      connect.on('ReceiveMessage', (message: Message) => {
        setMessages(prev => [...prev, message]);
        // Update last message in chat room
        setChatRooms(prev => prev.map(room =>
          room.id === message.roomId
            ? { ...room, lastMessage: message.content, lastMessageTime: message.timestamp, unreadCount: room.id !== selectedRoom?.id ? room.unreadCount + 1 : 0 }
            : room
        ));
      });

      connect.on('UserJoined', (roomId: string, userId: string, userName: string) => {
        console.log(`${userName} joined room ${roomId}`);
      });

      connect.on('UserLeft', (roomId: string, userId: string, userName: string) => {
        console.log(`${userName} left room ${roomId}`);
      });

      connect.on('RoomCreated', (roomInfo: any) => {
        setChatRooms(prev => [...prev, {
          id: roomInfo.id,
          name: roomInfo.name,
          participants: [roomInfo.creatorId],
          unreadCount: 0
        }]);
      });

      return () => {
        connect.stop();
      };
    }
  }, [session]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const loadChatRooms = async () => {
    if (!connection) return;

    try {
      const rooms = await connection.invoke('GetRooms');
      const chatRoomsData = rooms.map((room: any) => ({
        id: room.id,
        name: room.name,
        participants: [], // We'll need to get this from backend
        unreadCount: 0
      }));
      setChatRooms(chatRoomsData);

      // Auto-select general room if it exists
      const generalRoom = chatRoomsData.find((room: ChatRoom) => room.id === 'general');
      if (generalRoom) {
        setSelectedRoom(generalRoom);
      }
    } catch (error) {
      console.error('Failed to load rooms:', error);
      // Fallback to general room
      const defaultRoom: ChatRoom = {
        id: 'general',
        name: 'General',
        participants: [session?.user?.email || ''],
        unreadCount: 0
      };
      setChatRooms([defaultRoom]);
      setSelectedRoom(defaultRoom);
    }
  };

  const sendMessage = async () => {
    if (!connection || !selectedRoom || !newMessage.trim()) return;

    try {
      await connection.invoke('SendMessage', selectedRoom.id, newMessage);
      setNewMessage('');
    } catch (err) {
      console.error('Failed to send message:', err);
    }
  };

  const searchUsers = async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    try {
      // This would typically search your user database
      // For demo purposes, return mock results
      const mockUsers: User[] = [
        { id: '1', name: 'John Doe', email: 'john@example.com' },
        { id: '2', name: 'Jane Smith', email: 'jane@example.com' },
      ].filter(user =>
        user.email.toLowerCase().includes(query.toLowerCase()) ||
        user.name.toLowerCase().includes(query.toLowerCase())
      );
      setSearchResults(mockUsers);
    } catch (error) {
      console.error('Search failed:', error);
    } finally {
      setIsSearching(false);
    }
  };

  const createRoom = async () => {
    if (!connection || !newRoomName.trim()) return;

    try {
      const roomInfo = await connection.invoke('CreateRoom', newRoomName.trim(), false);
      setNewRoomName('');
      setIsCreateRoomOpen(false);
      // The RoomCreated event will handle adding it to the list
    } catch (error) {
      console.error('Failed to create room:', error);
    }
  };

  const createRoomForUser = async (user: User) => {
    if (!connection) return;

    const roomId = `private_${[session?.user?.email, user.email].sort().join('_')}`;
    const roomName = `${session?.user?.name?.split(' ')[0]} & ${user.name.split(' ')[0]}`;

    const newRoom: ChatRoom = {
      id: roomId,
      name: roomName,
      participants: [session?.user?.email || '', user.email],
      unreadCount: 0
    };

    setChatRooms(prev => [...prev, newRoom]);
    setSelectedRoom(newRoom);
    setSearchResults([]);

    // Join the room
    await connection.invoke('JoinRoom', roomId);
  };

  const selectRoom = (room: ChatRoom) => {
    setSelectedRoom(room);
    setChatRooms(prev => prev.map(r =>
      r.id === room.id ? { ...r, unreadCount: 0 } : r
    ));
    // Load messages for this room (would typically fetch from API)
    setMessages([]);
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">Loading...</div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  return (
    <div className="h-screen flex flex-col bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 border-b p-4">
        <div className="flex justify-between items-center">
          <h1 className="text-xl font-semibold">SignalR Chat</h1>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">Welcome, {session.user?.name}</span>
            <Button onClick={() => signOut()} variant="outline" size="sm">
              Sign Out
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar - Chat Rooms */}
        <div className="w-80 bg-white dark:bg-gray-800 border-r flex flex-col">
          {/* Search */}
          <div className="p-4 border-b">
            <Input
              placeholder="Search users by email..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                searchUsers(e.target.value);
              }}
            />
            {searchResults.length > 0 && (
              <div className="mt-2 max-h-40 overflow-y-auto bg-gray-50 dark:bg-gray-700 rounded-md">
                {searchResults.map(user => (
                  <div
                    key={user.id}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 cursor-pointer"
                    onClick={() => createRoomForUser(user)}
                  >
                    <div className="font-medium">{user.name}</div>
                    <div className="text-sm text-muted-foreground">{user.email}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Rooms List */}
          <div className="flex-1 overflow-y-auto">
            <div className="p-2">
              <div className="flex justify-between items-center mb-2 px-2">
                <h3 className="font-medium">Chat Rooms</h3>
                <AlertDialog open={isCreateRoomOpen} onOpenChange={setIsCreateRoomOpen}>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline">+</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Create New Room</AlertDialogTitle>
                      <AlertDialogDescription>
                        Enter a name for your new chat room.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="py-4">
                      <Label htmlFor="room-name">Room Name</Label>
                      <Input
                        id="room-name"
                        placeholder="Enter room name..."
                        value={newRoomName}
                        onChange={(e) => setNewRoomName(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && createRoom()}
                      />
                    </div>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={createRoom} disabled={!newRoomName.trim()}>
                        Create Room
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              {chatRooms.map(room => (
                <div
                  key={room.id}
                  className={`p-3 rounded-lg cursor-pointer mb-1 ${
                    selectedRoom?.id === room.id
                      ? 'bg-blue-100 dark:bg-blue-900'
                      : 'hover:bg-gray-100 dark:hover:bg-gray-700'
                  }`}
                  onClick={() => selectRoom(room)}
                >
                  <div className="flex justify-between items-start">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{room.name}</div>
                      {room.lastMessage && (
                        <div className="text-sm text-muted-foreground truncate">
                          {room.lastMessage}
                        </div>
                      )}
                    </div>
                    {room.unreadCount > 0 && (
                      <Badge variant="destructive" className="ml-2">
                        {room.unreadCount}
                      </Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Side - Chat Interface */}
        <div className="flex-1 flex flex-col">
          {selectedRoom ? (
            <>
              {/* Chat Header */}
              <div className="bg-white dark:bg-gray-800 border-b p-4">
                <h2 className="font-semibold">{selectedRoom.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {selectedRoom.participants.length} participants
                </p>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages
                  .filter(msg => msg.roomId === selectedRoom.id)
                  .map(message => (
                    <div
                      key={message.id}
                      className={`flex ${
                        message.senderId === session.user?.email ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <div
                        className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg ${
                          message.senderId === session.user?.email
                            ? 'bg-blue-500 text-white'
                            : 'bg-gray-200 dark:bg-gray-700'
                        }`}
                      >
                        <div className="text-sm font-medium">{message.senderName}</div>
                        <div>{message.content}</div>
                        <div className="text-xs opacity-70 mt-1">
                          {new Date(message.timestamp).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Input */}
              <div className="bg-white dark:bg-gray-800 border-t p-4">
                <div className="flex gap-2">
                  <Input
                    placeholder="Type a message..."
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
                    className="flex-1"
                  />
                  <Button onClick={sendMessage} disabled={!newMessage.trim()}>
                    Send
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center text-muted-foreground">
                <p className="text-lg mb-2">Select a chat room to start messaging</p>
                <p>Or search for users above to create a new conversation</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}